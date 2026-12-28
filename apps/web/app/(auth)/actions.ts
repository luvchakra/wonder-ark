"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { after } from "next/server";
import { createClient } from "@cofounderai/core/db/server";
import { recordSignupAcceptance } from "@cofounderai/core/privacy/legal-acceptance";
import { recordMemberSource } from "@cofounderai/core/privacy/member-source-record";
import { orgAddressClosedReason, refuseNonMemberOnOrgAddress } from "@/lib/org-sign-in-gate";
import { onOrgAddress } from "@/lib/org-host";
import { refuseWhileSignInClosed } from "@/lib/public-sign-in-gate";
import { SIGN_IN_CLOSED_MESSAGE, isPublicSignInOpenNow } from "@cofounderai/core/auth/public-sign-in";
import { publicFormRateLimited } from "../../lib/careers-rate-limit";
import { admitPilot, isPilotEmail } from "@cofounderai/core/auth/pilot-access";
import { mainAddressLanding } from "../../lib/sign-in-landing";
import { signInReturnPath } from "@cofounderai/core/help/access";
import {
  OAUTH_PROVIDER_LABELS,
  isOAuthProvider,
  readableOAuthError,
  type OAuthProvider,
} from "@cofounderai/core/auth/oauth-providers";

/** `email` refills the field, which React empties after every submit. `unconfirmed` asks the
 * form to offer a new confirmation link (ARK-43). */
export type AuthActionState = { error: string; email?: string; unconfirmed?: true } | null;
export type ResendState = { sent: boolean; message: string } | null;

function getCredentials(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  return { email, password };
}

export async function login(
  _prevState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  const { email, password } = getCredentials(formData);
  if (!email || !password) {
    return { error: "Email and password are required." };
  }

  // PLATFORM-P1-10.2: an organization's address admits only its own active members.
  const closed = await orgAddressClosedReason();
  if (closed) return { error: closed };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  // PLATFORM-P1-21.1: while sign-in is closed the database refuses the session itself, which
  // Supabase reports as a plain 500 with no code. An unconfirmed account can't get in
  // either, unless it is a pilot user's.
  if (
    (error?.status === 500 || error?.code === "email_not_confirmed") &&
    !(await isPublicSignInOpenNow()) &&
    !(error.code === "email_not_confirmed" && (await isPilotEmail(email)))
  ) {
    return { error: SIGN_IN_CLOSED_MESSAGE, email };
  }
  // ARK-43: Supabase says this only when the password is right, so it tells a stranger nothing.
  if (error?.code === "email_not_confirmed") {
    return {
      error: "Confirm your email first. Open the link we emailed you when you signed up, and check your spam folder.",
      email,
      unconfirmed: true,
    };
  }
  if (error?.code === "invalid_credentials") {
    return {
      error: "That email and password don't match. If you signed up another way, such as with Google, use that, or choose Forgot password.",
      email,
    };
  }
  if (error) {
    return { error: error.message, email };
  }
  const refused = (await refuseWhileSignInClosed(supabase)) ?? (await refuseNonMemberOnOrgAddress(supabase));
  if (refused) return { error: refused };

  // Signed in from a help page's redirect, or on a just-created organization's address:
  // back to that page. Only a fixed list qualifies (core/help/access.ts), so the form field
  // can't send anyone anywhere else.
  const back = signInReturnPath(String(formData.get("next") ?? ""));
  // PLATFORM-P1-10.16: on the main address a platform admin lands on the console.
  redirect(back ?? ((await onOrgAddress()) ? "/" : await mainAddressLanding(supabase)));
}

export async function signup(
  _prevState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  if (!(await isPublicSignInOpenNow())) return { error: SIGN_IN_CLOSED_MESSAGE };
  return createAccount(formData);
}

/**
 * PLATFORM-P1-21.3: signing up from a pilot invite link, open or not. The database holds a place
 * for the typed address if the link is still good, and refuses the account otherwise, so nothing
 * here or in the page can let anyone else in. A provider button (`provider`) needs the address
 * too: the account is made before Google sends the person back to us, so the place must already
 * be held.
 */
export async function joinAsPilot(token: string, _prevState: AuthActionState, formData: FormData): Promise<AuthActionState> {
  const { email, password } = getCredentials(formData);
  const provider = formData.get("provider");
  if (!email) return { error: provider ? "Enter the email address of the account you'll use first." : "Email and password are required." };
  // Before a place is held, so a mistake here doesn't hold one.
  if (!provider && password.length < 8) return { error: "Password must be at least 8 characters.", email };
  if (await publicFormRateLimited("pilot", 20)) return { error: "Too many tries. Try again in an hour.", email };
  const admitted = await admitPilot(token, email);
  if (admitted === "unavailable") return { error: "Your invite couldn't be checked just now. Try again in a minute.", email };
  if (admitted === "refused") return { error: "This invite link doesn't work any more. Ask for a new one.", email };
  if (!provider) return createAccount(formData);
  if (!isOAuthProvider(provider)) return { error: "That sign-in method isn't available.", email };
  return startOAuth(provider, "/dashboard", email);
}

async function createAccount(formData: FormData): Promise<AuthActionState> {
  const name = String(formData.get("name") ?? "").trim();
  const { email, password } = getCredentials(formData);
  if (!email || !password) {
    return { error: "Email and password are required." };
  }
  if (password.length < 8) {
    return { error: "Password must be at least 8 characters." };
  }

  // Supabase's confirmation link redirects to the project's dashboard-configured Site
  // URL unless we tell it otherwise -- without this, that link always points wherever
  // Site URL happens to be set (e.g. localhost) regardless of where the founder actually
  // signed up from. Reading the request's own origin means this works correctly in both
  // local dev and production without hardcoding either.
  const origin = (await headers()).get("origin") ?? "http://localhost:3000";

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: `${origin}/auth/callback?next=/dashboard`,
      data: name ? { full_name: name } : undefined,
    },
  });
  // An address that already has an account gets exactly what a new signup gets: "check
  // your email". Saying "User already registered" would tell anyone which addresses have
  // an account here (account enumeration). Hosted Supabase usually hides this itself
  // when confirmations are on, but not every Auth version does, so it isn't left to it.
  if (error && (error.code === "user_already_exists" || /already registered/i.test(error.message))) {
    redirect("/signup/check-email");
  }
  if (error) {
    return { error: error.message };
  }

  // PLATFORM-P1-09.4: the form says creating an account accepts the Terms and Privacy
  // Policy, so record that against the active versions. Only for a genuinely new user: an
  // address that already had an account comes back with no identities, and must not get an
  // acceptance recorded by whoever typed it in. Failing to record doesn't fail the signup --
  // the user is simply asked to accept on first sign-in.
  if (data.user && (data.user.identities?.length ?? 0) > 0) {
    await recordSignupAcceptance(data.user.id).catch((e: unknown) => {
      console.error("Signup policy acceptance not recorded:", e instanceof Error ? e.message : "unknown error");
    });
    // ARK-84: where they came from, once the reply is on its way: a sign-up never waits for it.
    const userId = data.user.id;
    after(() => recordMemberSource(userId, formData.get("memberSource")));
  }

  // If email confirmation is required, Supabase returns a user but no session.
  if (!data.session) {
    redirect("/signup/check-email");
  }

  // A new account lands on the dashboard, whose empty state points to the business
  // switcher for creating the first business -- there is no separate onboarding wizard.
  redirect("/dashboard");
}

/** ARK-43: a new sign-up confirmation link. Anyone can call this with any address, so the
 * answer is the same whether or not that address has an account waiting. Supabase allows one
 * email a minute to each address. */
export async function resendConfirmation(_prevState: ResendState, formData: FormData): Promise<ResendState> {
  const email = String(formData.get("email") ?? "").trim();
  if (!email) return { sent: false, message: "Email is required." };
  const sent = { sent: true, message: "If this account still needs confirming, a new link is on its way. Use the newest email." };
  // Same answer, so this never tells anyone who is a pilot user.
  if (!(await isPublicSignInOpenNow()) && !(await isPilotEmail(email))) return sent;
  const origin = (await headers()).get("origin") ?? "http://localhost:3000";
  const supabase = await createClient();
  const { error } = await supabase.auth.resend({
    type: "signup",
    email,
    options: { emailRedirectTo: `${origin}/auth/callback?next=/dashboard` },
  });
  if (error?.code === "over_email_send_rate_limit") return { sent: false, message: "Too soon. Wait a minute, then try again." };
  if (error) return { sent: false, message: "The email couldn't be sent. Try again in a few minutes." };
  return sent;
}

export async function requestPasswordReset(
  _prevState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  const email = String(formData.get("email") ?? "").trim();
  if (!email) {
    return { error: "Email is required." };
  }

  const origin = (await headers()).get("origin") ?? "http://localhost:3000";
  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${origin}/auth/callback?next=/reset-password`,
  });
  // Supabase intentionally doesn't say whether the email is registered (avoids leaking
  // which emails have an account) -- an error here means the *request itself* failed
  // (rate limit, malformed email), not "no account found", so it's safe to surface.
  if (error) {
    return { error: error.message };
  }

  redirect("/forgot-password/check-email");
}

export async function updatePassword(
  _prevState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  const password = String(formData.get("password") ?? "");
  const confirmPassword = String(formData.get("confirmPassword") ?? "");
  if (password.length < 8) {
    return { error: "Password must be at least 8 characters." };
  }
  if (password !== confirmPassword) {
    return { error: "Passwords do not match." };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    return { error: error.message };
  }

  // A reset is often the response to someone else having had the password, so end every
  // other session rather than leaving them signed in with the old one. Best-effort: the
  // password is already changed, and failing the whole action here would tell the founder
  // the reset did not work when it did.
  await supabase.auth.signOut({ scope: "others" });

  redirect("/dashboard");
}

/** Optional OAuth (landing-page-requirements.md's auth sections): Google, Microsoft
 * (`azure`) and LinkedIn (`linkedin_oidc`). Each works once enabled as a provider in the
 * Supabase project's Auth settings; until then the button is hidden
 * (core/auth/oauth-providers.ts) and Supabase itself returns a clean "provider not
 * enabled" error rather than this failing silently.
 *
 * A server action's arguments arrive from the client, so the provider is checked against
 * the allowlist, and the post-auth destination is the dashboard -- or, when sign-in started
 * from a help page's redirect, that help page, checked against the fixed help-page shape
 * (core/help/access.ts). Nothing else the client sends can steer the redirect. */
export async function signInWithOAuthProvider(provider: OAuthProvider, formData?: FormData) {
  if (!isOAuthProvider(provider)) redirect(`/login?error=${encodeURIComponent("That sign-in method isn't available.")}`);
  const closed = await orgAddressClosedReason();
  if (closed) redirect(`/login?error=${encodeURIComponent(closed)}`);
  const next = formData instanceof FormData ? formData.get("next") : null;
  const returnTo = typeof next === "string" ? next : null;
  const destination = signInReturnPath(returnTo) ?? ((await onOrgAddress()) ? "/" : "/dashboard");
  const failed = await startOAuth(provider, destination);
  redirect(`/login?error=${encodeURIComponent(failed.error)}`);
}

/** Sends the browser to the provider, or says why it can't. `email` picks the account there. */
async function startOAuth(provider: OAuthProvider, destination: string, email?: string): Promise<{ error: string; email?: string }> {
  const origin = (await headers()).get("origin") ?? "http://localhost:3000";
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: {
      // The request's own origin: on an organization's address, social sign-in returns there
      // (needs the wildcard in Supabase's redirect allow-list) and lands on its home.
      redirectTo: `${origin}/auth/callback?next=${destination}`,
      // ARK-44: without this, Google and Microsoft reuse the last account without asking, so
      // after logging out there was no way to sign in as someone else. LinkedIn has no
      // account chooser to ask for.
      ...(provider === "linkedin_oidc" ? {} : { queryParams: { prompt: "select_account", ...(email ? { login_hint: email } : {}) } }),
      // Microsoft only returns the address when asked for the `email` scope; without it
      // Supabase can't create the user (Supabase's Azure guide).
      ...(provider === "azure" ? { scopes: "email" } : {}),
    },
  });
  if (error || !data.url) {
    // The most common failure here is that nobody has switched the provider on in the
    // Supabase dashboard yet, and Supabase says so in its own API vocabulary --
    // readableOAuthError turns that into an instruction. The button is normally hidden in
    // that case, so this is the path for a provider disabled between the page render and
    // the click, or a probe that failed open.
    const reason = error?.message
      ? readableOAuthError(error.message, provider)
      : `${OAUTH_PROVIDER_LABELS[provider]} sign-in is not available yet.`;
    return { error: reason, email };
  }
  redirect(data.url);
}
