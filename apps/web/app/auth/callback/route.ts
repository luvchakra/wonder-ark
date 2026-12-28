import { NextResponse } from "next/server";
import type { EmailOtpType, SupabaseClient } from "@supabase/supabase-js";
import { SIGN_IN_CLOSED_MESSAGE, isPublicSignInOpenNow } from "@cofounderai/core/auth/public-sign-in";
import { createClient } from "@cofounderai/core/db/server";
import { safeRedirectPath } from "../../../lib/safe-redirect";
import { mainAddressLanding } from "../../../lib/sign-in-landing";
import { refuseNonMemberOnOrgAddress } from "../../../lib/org-sign-in-gate";
import { refuseWhileSignInClosed } from "../../../lib/public-sign-in-gate";

/**
 * Landing point for every Supabase Auth email link — signup confirmation, magic link and
 * password recovery — plus the OAuth redirect. It turns whatever the link carries into a
 * session cookie, then forwards to `next`.
 *
 * Supabase sends one of three shapes, and which one depends on the project's email
 * template, so all three are handled here rather than assuming a single configuration:
 *
 * - `?token_hash=…&type=recovery` — consumed with verifyOtp(). This is the shape to
 *   prefer: it carries everything needed in the URL, so a link requested on a laptop
 *   still works when the email is opened on a phone. It requires the Supabase project's
 *   "Reset password" template to link to
 *   `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=recovery&next=/reset-password`
 *   instead of the default `{{ .ConfirmationURL }}`.
 * - `?code=…` — PKCE, what `{{ .ConfirmationURL }}` produces for a request that began in
 *   this app. The code verifier lives in a cookie on the browser that asked for the
 *   reset, so this shape only works if the link is opened in that same browser.
 * - `?error=…&error_description=…` — Supabase itself rejected the link (expired, or
 *   already used).
 *
 * A link that cannot be consumed must say why. Silently landing on /login looks to a
 * founder like the reset "did nothing", and they retry the same dead link.
 */

/** Fixed internal destinations: `next` is attacker-controllable, so it never decides
 * where a *failed* link goes. */
const RECOVERY_FALLBACK = "/forgot-password";
const DEFAULT_FALLBACK = "/login";

/** Supabase's own wording for a PKCE link opened somewhere other than where it was
 * requested is about the code verifier, which means nothing to a founder. */
function readableReason(message: string): string {
  if (/code verifier/i.test(message)) {
    return "That link was opened in a different browser or device than the one that asked for it. Request a new link and open it here.";
  }
  return message;
}

/** PLATFORM-P1-10.16: a sign-in that asked for no particular page lands a platform admin
 * on the console (main address only). A page that was asked for is left alone. */
async function landing(supabase: unknown, next: string): Promise<string> {
  return next === "/dashboard" ? mainAddressLanding(supabase) : next;
}

/** Who this browser is signed in as, or null. */
async function signedInUserId(supabase: SupabaseClient): Promise<string | null> {
  const { data } = await supabase.auth.getUser();
  return data.user?.id ?? null;
}

/** PLATFORM-P1-21.1: while sign-in is closed, only a platform admin or a pilot user gets a new
 * session.
 * Someone already signed in may still follow their own link, such as the one that sets a
 * password. */
async function refuseNewSession(supabase: SupabaseClient, before: string | null): Promise<string | null> {
  const alreadyIn = before !== null && before === (await signedInUserId(supabase));
  return (alreadyIn ? null : await refuseWhileSignInClosed(supabase)) ?? refuseNonMemberOnOrgAddress(supabase);
}

/** The database's own refusal of a session while sign-in is closed reaches us as Supabase's
 * bare 500, which would tell the person nothing. */
async function sessionError(error: { status?: number; message: string }): Promise<string> {
  return error.status === 500 && !(await isPublicSignInOpenNow()) ? SIGN_IN_CLOSED_MESSAGE : error.message;
}

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  // Only ever a path on this site: `next` arrives on the URL (see lib/safe-redirect.ts).
  const next = safeRedirectPath(searchParams.get("next"));
  const providerError = searchParams.get("error_description") ?? searchParams.get("error");

  const isRecovery = type === "recovery" || next === "/reset-password";
  const fail = (reason: string) =>
    NextResponse.redirect(
      `${origin}${isRecovery ? RECOVERY_FALLBACK : DEFAULT_FALLBACK}?error=${encodeURIComponent(
        readableReason(reason),
      )}`,
    );

  // PLATFORM-P1-21.1/21.3: the database refused the account Google or another provider was making.
  if (providerError && searchParams.get("error_code") === "unexpected_failure" && !(await isPublicSignInOpenNow())) {
    return fail(`${SIGN_IN_CLOSED_MESSAGE} If you have an invite link, open it again and enter the same address as the account you choose.`);
  }
  if (providerError) return fail(providerError);

  if (tokenHash && type) {
    const supabase = await createClient();
    const before = await signedInUserId(supabase);
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (error) return fail(await sessionError(error));
    const refused = await refuseNewSession(supabase, before);
    if (refused) return fail(refused);
    return NextResponse.redirect(`${origin}${await landing(supabase, next)}`);
  }

  if (code) {
    const supabase = await createClient();
    const before = await signedInUserId(supabase);
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) return fail(await sessionError(error));
    // PLATFORM-P1-10.2: on an organization's address (social sign-in returns there), only its
    // members keep the new session.
    const refused = await refuseNewSession(supabase, before);
    if (refused) return fail(refused);
    return NextResponse.redirect(`${origin}${await landing(supabase, next)}`);
  }

  return fail("That link is missing its confirmation code. Request a new one.");
}
