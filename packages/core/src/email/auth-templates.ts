import { BRAND_NAME } from "../lib/brand";
import { SITE_URL } from "../site";
import { renderEmailHtml, type EmailAction } from "./render";

/**
 * EMAIL-BRAND-01: the emails Supabase Auth sends itself (sign-up confirmation, password
 * reset, "your password changed"), in the same layout as every other platform email.
 *
 * They live in the Supabase project's settings, not in this app, so this file is their
 * source: the test writes them to `supabase/templates/`, the local stack reads them from
 * there (`supabase/config.toml`), and `docs/ops/deployment-setup.md` says how to put them
 * on a hosted project. The `{{ … }}` parts are filled in by Supabase.
 *
 * Both links go to `/auth/callback` with a `token_hash`, not `{{ .ConfirmationURL }}`: that
 * one only works in the browser that asked for it. `{{ .RedirectTo }}` is the address the
 * app passed (`…/auth/callback?next=…`), so a link asked for on an organization's address
 * returns there; Supabase puts only allow-listed addresses in it.
 */
const link = (type: "email" | "recovery") => `{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=${type}`;

type AuthTemplate = { subject: string; heading: string; body: string; action?: EmailAction };

const TEMPLATES = {
  confirmation: {
    subject: `Confirm your email for ${BRAND_NAME}`,
    heading: "Confirm your email",
    body: `Thanks for signing up for ${BRAND_NAME}. Confirm this email address to finish creating your account.\n\nThe link works once, for one hour. If you didn't sign up, you can ignore this email.`,
    action: { label: "Confirm email", url: link("email") },
  },
  recovery: {
    subject: `Reset your ${BRAND_NAME} password`,
    heading: "Reset your password",
    body: `We received a request to reset the password for your ${BRAND_NAME} account.\n\nThe link works once, for one hour. If you didn't ask for this, you can ignore this email and your password stays the same.`,
    action: { label: "Choose a new password", url: link("recovery") },
  },
  password_changed_notification: {
    subject: `Your ${BRAND_NAME} password was changed`,
    heading: "Your password was changed",
    body: `The password for your ${BRAND_NAME} account {{ .Email }} was just changed.\n\nIf this wasn't you, use "Forgot password?" on the sign-in page straight away, then reply to this email.`,
  },
} satisfies Record<string, AuthTemplate>;

export type AuthTemplateName = keyof typeof TEMPLATES;
export const AUTH_TEMPLATE_NAMES = Object.keys(TEMPLATES) as AuthTemplateName[];

export function authEmailTemplate(name: AuthTemplateName): { subject: string; html: string } {
  const { subject, ...content }: AuthTemplate = TEMPLATES[name];
  const html = renderEmailHtml({ brandName: BRAND_NAME, ...content, websiteUrl: "{{ .SiteURL }}", replyToEmail: "", platform: true });
  // The logo comes from whichever site the Supabase project serves.
  return { subject, html: `${html.replaceAll(SITE_URL, "{{ .SiteURL }}")}\n` };
}
