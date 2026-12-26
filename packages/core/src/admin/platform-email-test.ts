import { z } from "zod";
import { requireSuperadmin } from "../rbac/platform-admin";
import { brandName } from "../lib/brand";
import { distinctSubject, platformSender, sendPlatformEmail } from "../email/platform-mailer";
import { renderEmailHtml, renderEmailText } from "../email/render";
import { SITE_URL } from "../site";
import { loadPlatformKeys } from "./platform-key-store";

/**
 * PLATFORM-P1-14.4 ("Send test email"): proves the SMTP mailbox saved on the Keys page works,
 * by sending one fixed message through the same sender every other platform email uses.
 *
 * It says nothing about sign-up and password-reset emails: Supabase Auth sends those with
 * SMTP settings of its own, and the page says so.
 *
 * One press is one attempt. The outcome is reported as the mail server gave it, and an
 * unknown one is never retried here. The address is not logged.
 */
export const platformTestEmailSchema = z.object({
  to: z.string().trim().max(254, "Enter one email address.").email("Enter one email address."),
});
export type PlatformTestEmailInput = z.input<typeof platformTestEmailSchema>;

export type PlatformTestEmailResult =
  | { status: "sent"; to: string; from: string }
  | { status: "failed" | "unknown"; reason: string };

export async function sendPlatformTestEmail(input: PlatformTestEmailInput): Promise<PlatformTestEmailResult> {
  await requireSuperadmin();
  const parsed = platformTestEmailSchema.safeParse(input);
  if (!parsed.success) return { status: "failed", reason: parsed.error.issues[0]?.message ?? "Enter one email address." };
  const { to } = parsed.data;

  // A value replaced moments ago is the one to test, not this server's minute-old copy.
  await loadPlatformKeys({ force: true });
  const from = (await platformSender())?.fromEmail ?? "";
  const subject = `${brandName()} test email`;
  const body = `This is a test from ${brandName()}'s admin portal. If you can read it, the mailbox on the Keys page can send email.`;
  const result = await sendPlatformEmail({
    to,
    subject: distinctSubject(subject),
    text: renderEmailText(body),
    html: renderEmailHtml({ brandName: brandName(), heading: subject, body, websiteUrl: SITE_URL, replyToEmail: from, platform: true }),
  });
  console.info(`[platform-email-test] outcome=${result.status}`);
  if (result.status !== "sent") return { status: result.status, reason: result.reason };
  return { status: "sent", to, from };
}
