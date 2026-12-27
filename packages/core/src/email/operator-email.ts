import { createAdminClient } from "../db/admin";
import { brandName } from "../lib/brand";
import { SITE_URL } from "../site";
import { EMAIL_NOT_SET_UP, platformSender, sendPlatformEmail } from "./platform-mailer";
import { portalRecipients, type OperatorEmailId } from "./portal-emails";
import { renderEmailHtml, renderEmailText } from "./render";

/** Every platform operator's address: active rows in platform.admins plus the
 * PLATFORM_ADMIN_EMAILS bootstrap list (rbac/platform-admin.ts). */
export async function operatorEmails(): Promise<string[]> {
  const emails = new Set(
    (process.env.PLATFORM_ADMIN_EMAILS ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  );
  const { data, error } = await createAdminClient({ schema: "platform" }).from("admins").select("user_id").is("revoked_at", null);
  if (error) throw new Error(error.message);
  const auth = createAdminClient();
  for (const row of (data ?? []) as { user_id: string }[]) {
    const { data: user } = await auth.auth.admin.getUserById(row.user_id);
    if (user?.user?.email) emails.add(user.user.email.toLowerCase());
  }
  return [...emails];
}

/** `unknown`: the connection ended after the server may have taken the message, so it must
 * not be sent again on its own (platform-mailer.ts). `off`: the owner switched this email off
 * on the WonderApps portal. */
export type OperatorEmailResult = { status: "sent" } | { status: "failed" | "unknown" | "off"; reason: string };

/** Emails the platform's operators from the platform's own mailbox (EMAIL-SMTP-01), at the
 * addresses the owner set on the WonderApps portal, or `operators` when it can't say. */
export async function emailOperators(id: OperatorEmailId, operators: string[], subject: string, body: string): Promise<OperatorEmailResult> {
  const sender = await platformSender();
  if (!sender) return { status: "failed", reason: EMAIL_NOT_SET_UP };
  const to = await portalRecipients(id, operators);
  if (to.length === 0 && operators.length > 0) return { status: "off", reason: "This email is switched off on the WonderApps portal." };
  if (to.length === 0) return { status: "failed", reason: "No platform operator has an email address." };
  const result = await sendPlatformEmail({
    to,
    subject,
    html: renderEmailHtml({ brandName: brandName(), heading: subject, body, websiteUrl: SITE_URL, replyToEmail: sender.fromEmail, platform: true }),
    text: renderEmailText(body),
  });
  return result.status === "sent" ? { status: "sent" } : { status: result.status, reason: result.reason };
}
