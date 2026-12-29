import { createAdminClient } from "../db/admin";
import { platformSender, sendPlatformEmail } from "../email/platform-mailer";
import { renderEmailHtml, renderEmailText } from "../email/render";
import { handOverFeedbackQuietly } from "../feedback/tickets";
import { brandName } from "../lib/brand";
import { isPlatformAdminEmail } from "../rbac/platform-admin-emails";
import { SITE_URL } from "../site";

/**
 * ARK-43: deleting your own account. `core.delete_account` does it all in one transaction, so
 * it either happened or it didn't. Server-only, with the service role: callers must have
 * checked who is asking, and their password, first.
 */
export type DeletionOutcome = "leave" | "close" | "blocked";
export type DeletionPlan = { name: string; outcome: DeletionOutcome }[];

/** What deleting this account would do to each business it belongs to. */
export async function accountDeletionPlan(userId: string): Promise<DeletionPlan> {
  const { data, error } = await createAdminClient({ schema: "core" }).rpc("account_deletion_plan", { p_user: userId });
  if (error) throw error;
  return toPlan(data);
}

function toPlan(rows: unknown): DeletionPlan {
  return ((rows ?? []) as DeletionPlan).map(({ name, outcome }) => ({ name, outcome }));
}

export async function deleteAccount(user: { id: string; email: string }): Promise<{ ok: true; plan: DeletionPlan } | { ok: false; error: string }> {
  // The other half of the platform admin list, which the database can't see.
  if (isPlatformAdminEmail(user.email)) return { ok: false, error: "A platform admin's account can't be deleted here." };
  const { data, error } = await createAdminClient({ schema: "core" }).rpc("delete_account", { p_user: user.id });
  if (!error) return { ok: true, plan: toPlan(data) };
  if (error.code === "22023") return { ok: false, error: "Transfer ownership of the business other people work in first, then try again." };
  if (error.code === "42501") return { ok: false, error: "A platform admin's account can't be deleted here." };
  console.error(`[delete-account] failed code=${error.code}`);
  return { ok: false, error: "Your account couldn't be deleted. Nothing was changed. Try again in a few minutes." };
}

/** After the account is gone: the confirmation email, any waitlist entry, the text of
 * their feedback tickets, then the profile photos. None can bring
 * the account back, so a failure is logged and nothing more. */
export async function cleanUpDeletedAccount(input: { id: string; email: string; plan: DeletionPlan }): Promise<void> {
  try {
    const result = await sendAccountDeletedEmail(input.email, input.plan);
    console.info(`[delete-account] email outcome=${result}`);
  } catch {
    console.error("[delete-account] email failed");
  }
  // PLATFORM-P1-21.2: the same address may be on the waitlist.
  try {
    const { error } = await createAdminClient({ schema: "platform" }).from("waitlist").delete().eq("email", input.email.toLowerCase());
    if (error) throw error;
  } catch {
    console.error("[delete-account] waitlist entry not removed");
  }
  // PLATFORM-P1-19.3: deleting the account marked their messages to be forgotten.
  await handOverFeedbackQuietly();
  try {
    const avatars = createAdminClient().storage.from("avatars");
    const { data } = await avatars.list(input.id, { limit: 1000 });
    if (data?.length) await avatars.remove(data.map((file) => `${input.id}/${file.name}`));
  } catch {
    console.error("[delete-account] photos not removed");
  }
}

export async function sendAccountDeletedEmail(to: string, plan: DeletionPlan): Promise<string> {
  const sender = await platformSender();
  if (!sender) return "not set up";
  const closed = plan.filter((b) => b.outcome === "close").map((b) => `- ${b.name}`);
  const subject = `Your ${brandName()} account was deleted`;
  const body = [
    `Your ${brandName()} account ${to} was deleted, as you asked. Your sign-in and profile are gone, and you no longer have access to any business.`,
    closed.length ? `Only you belonged to these, so they were switched off and their records are kept:\n${closed.join("\n")}` : null,
    "If this wasn't you, reply to this email straight away.",
  ]
    .filter(Boolean)
    .join("\n\n");
  const result = await sendPlatformEmail({
    to,
    subject,
    text: renderEmailText(body),
    html: renderEmailHtml({ brandName: brandName(), heading: "Your account was deleted", body, websiteUrl: SITE_URL, replyToEmail: sender.fromEmail, platform: true }),
  });
  return result.status;
}
