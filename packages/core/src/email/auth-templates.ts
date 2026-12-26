import { brandName } from "../lib/brand";
import { renderEmailHtml, type EmailAction } from "./render";

/**
 * EMAIL-BRAND-01: the emails Supabase Auth sends itself (sign-up confirmation, password
 * reset, "your password changed"), in the same layout as every other platform email.
 *
 * ARK-83: they are the fallback now. With Supabase's Send Email Hook on, WonderArk sends its
 * own (auth-email.ts, same wording, current branding); switched off, Supabase uses these.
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

/**
 * HUB-35: Gmail groups emails with the same subject and folds repeated content behind "•••",
 * so the button of a second sign-up or reset email was hidden. Supabase has no time to offer
 * here, so four characters of the link's own hash tell the emails apart. (The hash can start
 * with "pkce_", which is skipped; the other 50-odd characters stay out of the subject.)
 */
const ref = "(ref {{ slice .TokenHash 5 9 }})";

type AuthTemplate = { subject: string; heading: string; body: string; action?: EmailAction };

const templates = () => ({
  confirmation: {
    subject: `Confirm your email for ${brandName()} ${ref}`,
    heading: "Confirm your email",
    body: `Thanks for signing up for ${brandName()}. Confirm this email address to finish creating your account.\n\nThe link works once, for one hour. If you didn't sign up, you can ignore this email.`,
    action: { label: "Confirm email", url: link("email") },
  },
  recovery: {
    subject: `Reset your ${brandName()} password ${ref}`,
    heading: "Reset your password",
    body: `We received a request to reset the password for your ${brandName()} account.\n\nThe link works once, for one hour. If you didn't ask for this, you can ignore this email and your password stays the same.`,
    action: { label: "Choose a new password", url: link("recovery") },
  },
  password_changed_notification: {
    subject: `Your ${brandName()} password was changed`,
    heading: "Your password was changed",
    body: `The password for your ${brandName()} account {{ .Email }} was just changed.\n\nIf this wasn't you, use "Forgot password?" on the sign-in page straight away, then reply to this email.`,
  },
}) satisfies Record<string, AuthTemplate>;

export type AuthTemplateName = keyof ReturnType<typeof templates>;
export const AUTH_TEMPLATE_NAMES = Object.keys(templates()) as AuthTemplateName[];

export function authEmailTemplate(name: AuthTemplateName): { subject: string; html: string } {
  const { subject, ...content }: AuthTemplate = templates()[name];
  const html = renderEmailHtml({ brandName: brandName(), ...content, websiteUrl: "{{ .SiteURL }}", replyToEmail: "", platform: true });
  return { subject, html: `${html}\n` };
}
