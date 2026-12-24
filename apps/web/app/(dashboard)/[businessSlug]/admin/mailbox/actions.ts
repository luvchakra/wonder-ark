"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { runAiAction, type AiActionState } from "@cofounderai/core/actions/ai-action-state";
import { saveSenderMailbox, sendMailboxTest } from "@cofounderai/module-discovery/lib/campaigns/mailbox";
import { businessPath } from "@/lib/business-path";
import { mailboxReturnPath } from "@/lib/mailbox-settings";

/**
 * DISC-CAMP-P0-02.5, Connect: saves what the form holds, then sends one message through the
 * mailbox to the acting user's own account address. The mailbox is verified only when the
 * mail server accepted that message. With the servers left blank they are worked out from the
 * address (`saveSenderMailbox`). The fold's fields are absent from the form while it is
 * closed, which reads the same as blank.
 *
 * Once verified, a person who came from a campaign (`next`) goes back to it.
 */
export async function connectMailboxAction(businessId: string, next: string | null, _prevState: AiActionState, formData: FormData): Promise<AiActionState> {
  return runAiAction(async () => {
    const field = (name: string) => String(formData.get(name) ?? "");
    const saved = await saveSenderMailbox(businessId, {
      fromName: field("fromName"),
      fromEmail: field("fromEmail"),
      smtpHost: field("smtpHost"),
      smtpPort: field("smtpPort"),
      username: field("username"),
      password: field("password"),
      imapHost: field("imapHost"),
      dailyLimit: field("dailyLimit"),
    });
    if (saved.status === "invalid") throw new Error(saved.message);
    const tested = await sendMailboxTest(businessId);
    const path = await businessPath(businessId);
    revalidatePath(`${path}/admin/mailbox`);
    // Every offering's campaign pages show this mailbox.
    revalidatePath(`${path}/discovery`, "layout");
    if (tested.status === "failed") {
      throw new Error(`Saved, but the test wasn't sent. ${tested.message}${saved.signInHint && /sign-in/.test(tested.message) ? ` ${saved.signInHint}` : ""}`);
    }
    const back = mailboxReturnPath(path, next);
    if (back) redirect(back);
  });
}
