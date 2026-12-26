import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { ensureBrand } from "../brand/load";
import { brandName } from "../lib/brand";
import { SITE_URL } from "../site";
import { distinctSubject, platformSender, sendPlatformEmail, EMAIL_NOT_SET_UP } from "./platform-mailer";
import { renderEmailHtml, renderEmailText, type EmailAction } from "./render";
import type { SendResult } from "./smtp";

/**
 * ARK-83 (owner, 2026-12-26): WonderArk writes and sends its own account emails. Supabase Auth
 * still holds the accounts and passwords, makes each link and limits how many go out; its Send
 * Email Hook hands each one to /api/webhooks/auth-email. So these follow Platform admin →
 * Branding like every other email, which Supabase's own templates (auth-templates.ts) can't.
 * Switching the hook off in Supabase brings those back.
 *
 * Supabase repeats a hook only after a 429 or 503, which the route never answers, so an email
 * is not sent twice.
 */
const TOLERANCE_S = 300;

/** Whether Supabase Auth sent this (Standard Webhooks): signed with our secret, in the last
 * five minutes. Anyone else could otherwise send mail from our mailbox. */
export function signedByAuth(headers: Headers, body: string, secret: string | undefined, now = Date.now()): boolean {
  const key = Buffer.from((secret ?? "").replace(/^v1,/, "").replace(/^whsec_/, ""), "base64");
  const id = headers.get("webhook-id");
  const at = headers.get("webhook-timestamp");
  const given = headers.get("webhook-signature");
  if (key.length < 16 || !id || !at || !given || !(Math.abs(now / 1000 - Number(at)) <= TOLERANCE_S)) return false;
  const expected = createHmac("sha256", key).update(`${id}.${at}.${body}`).digest();
  return given.split(" ").some((one) => {
    const [version, signature] = one.split(",");
    const bytes = Buffer.from(signature ?? "", "base64");
    return version === "v1" && bytes.length === expected.length && timingSafeEqual(bytes, expected);
  });
}

const text = z.string().nullish().transform((value) => value ?? "");
const payloadSchema = z.object({
  user: z.object({ email: z.string().email(), new_email: text }),
  email_data: z.object({ token: text, token_hash: text, token_hash_new: text, redirect_to: text, email_action_type: z.string() }),
});
export type AuthEmailPayload = z.infer<typeof payloadSchema>;

export function readAuthEmail(body: string): AuthEmailPayload | null {
  try {
    const parsed = payloadSchema.safeParse(JSON.parse(body));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

const CALLBACK = "/auth/callback";

/**
 * The link goes to our own page with a token hash, so it works on any device. It returns to the
 * address that asked (an organization's, say) only when that is one of ours; anything else, or
 * nothing, goes to the main address.
 */
function linkTo(redirectTo: string, tokenHash: string, type: "email" | "recovery" | "invite" | "email_change", baseHost = process.env.BASE_APP_HOST): string {
  const site = new URL(SITE_URL);
  const asked = URL.canParse(redirectTo) ? new URL(redirectTo) : null;
  const ours =
    asked !== null &&
    asked.protocol === site.protocol &&
    asked.pathname === CALLBACK &&
    !asked.username &&
    (asked.host === site.host || (Boolean(baseHost) && asked.host.endsWith(`.${baseHost}`)));
  const url = ours ? asked : new URL(CALLBACK, site);
  if (!ours && type === "recovery") url.searchParams.set("next", "/reset-password");
  url.searchParams.set("token_hash", tokenHash);
  url.searchParams.set("type", type);
  return url.toString();
}

type AuthEmail = { to: string; subject: string; heading: string; body: string; action?: EmailAction };
const IGNORE = "If you didn't ask for this, you can ignore this email.";

/** The emails one request needs: one, or for a change of address one to each. Null for a kind
 * nobody writes, so it is reported and never silently dropped. */
export function authEmails({ user, email_data: d }: AuthEmailPayload): AuthEmail[] | null {
  const name = brandName();
  const to = user.email;
  switch (d.email_action_type) {
    case "password_changed_notification":
      return [{
        to,
        subject: `Your ${name} password was changed`,
        heading: "Your password was changed",
        body: `The password for your ${name} account ${to} was just changed.\n\nIf this wasn't you, use "Forgot password?" on the sign-in page straight away, then reply to this email.`,
      }];
    case "reauthentication":
      return d.token ? [{ to, subject: `Your ${name} verification code`, heading: "Your verification code", body: `Enter this code to go on: **${d.token}**\n\nIt expires shortly. ${IGNORE}` }] : null;
  }
  if (!d.token_hash) return null;
  switch (d.email_action_type) {
    case "signup":
      return [{
        to,
        subject: `Confirm your email for ${name}`,
        heading: "Confirm your email",
        body: `Thanks for signing up for ${name}. Confirm this email address to finish creating your account.\n\nThe link works once, for one hour. If you didn't sign up, you can ignore this email.`,
        action: { label: "Confirm email", url: linkTo(d.redirect_to, d.token_hash, "email") },
      }];
    case "recovery":
      return [{
        to,
        subject: `Reset your ${name} password`,
        heading: "Reset your password",
        body: `We received a request to reset the password for your ${name} account.\n\nThe link works once, for one hour. If you didn't ask for this, you can ignore this email and your password stays the same.`,
        action: { label: "Choose a new password", url: linkTo(d.redirect_to, d.token_hash, "recovery") },
      }];
    case "magiclink":
    case "email":
      return [{ to, subject: `Your ${name} sign-in link`, heading: "Your sign-in link", body: `Open the link below to sign in to ${name}. It works once, for one hour.\n\n${IGNORE}`, action: { label: "Sign in", url: linkTo(d.redirect_to, d.token_hash, "email") } }];
    case "invite":
      return [{ to, subject: `You've been invited to ${name}`, heading: "You've been invited", body: `Open the link below to set up your ${name} account. It works once.\n\n${IGNORE}`, action: { label: "Accept the invitation", url: linkTo(d.redirect_to, d.token_hash, "invite") } }];
    case "email_change": {
      if (!user.new_email) return null;
      const both = d.token_hash_new ? "We sent a link to both addresses, and the email changes once both are opened. " : "";
      const email = (address: string, hash: string): AuthEmail => ({
        to: address,
        subject: `Confirm your new ${name} sign-in email`,
        heading: "Change your sign-in email",
        body: `Someone signed in to your ${name} account asked to change its email from ${to} to ${user.new_email}.\n\n${both}If you didn't ask for this, don't open the link, and reset your password.`,
        action: { label: "Confirm this change", url: linkTo(d.redirect_to, hash, "email_change") },
      });
      // Supabase's names run backwards: token_hash_new is for the current address, token_hash for the new one.
      return [...(d.token_hash_new ? [email(to, d.token_hash_new)] : []), email(user.new_email, d.token_hash)];
    }
    default:
      return null;
  }
}

/** Writes and sends what Supabase Auth asked for. The worst outcome of the emails it needed. */
export async function sendAuthEmail(payload: AuthEmailPayload): Promise<SendResult> {
  await ensureBrand();
  const sender = await platformSender();
  if (!sender) return { status: "failed", reason: EMAIL_NOT_SET_UP };
  const emails = authEmails(payload);
  if (!emails) return { status: "failed", reason: `No email is written for "${payload.email_data.email_action_type.slice(0, 60)}".` };
  const results = await Promise.all(
    emails.map(({ to, subject, heading, body, action }) =>
      sendPlatformEmail({
        to,
        subject: distinctSubject(subject),
        html: renderEmailHtml({ brandName: brandName(), heading, body, action, websiteUrl: SITE_URL, replyToEmail: sender.fromEmail, platform: true }),
        text: renderEmailText(body, null, action),
      }),
    ),
  );
  return results.find((r) => r.status === "failed") ?? results.find((r) => r.status === "unknown") ?? results[0]!;
}
