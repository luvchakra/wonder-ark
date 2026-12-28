import { MailCheck } from "lucide-react";
import type { AiActionState } from "@cofounderai/core/actions/ai-action-state";
import { platformSender } from "@cofounderai/core/email/platform-mailer";
import { brandName } from "@cofounderai/core/lib/brand";
import { getAutoSend } from "../../lib/auto-send/settings";
import { runningCampaignCount, type SenderMailboxView } from "../../lib/campaigns/mailbox";
import { ActivateButton } from "./activate-button";

/**
 * DISC-CAMP-P0-02.7 (owner, 2026-12-28): at the top of the page, which mailbox is connected
 * and that emails go out from it, with Disconnect beside it. A mailbox that isn't working
 * gets Disconnect alone: the form already says what is wrong with it.
 */

/** What Disconnect does, in this offering's own numbers. Each line is something
 * `disconnectSenderMailbox`, or a send without a mailbox, really does. */
export function disconnectLines(input: { mailbox: Pick<SenderMailboxView, "fromEmail" | "imapHost">; running: number; platformSends: boolean; autoSend: boolean }): string[] {
  const { mailbox, running, platformSends, autoSend } = input;
  return [
    running > 0
      ? `${running === 1 ? "The running campaign is" : `All ${running} running campaigns are`} paused straight away. Nothing more is sent until you connect a mailbox and resume.`
      : "No campaign is sending now, and none can start until you connect a mailbox.",
    `The saved password for ${mailbox.fromEmail} is deleted. You can connect it again at any time.`,
    ...(mailbox.imapHost ? ["Replies that arrive there are no longer picked up here."] : []),
    ...(platformSends
      ? [`Other emails from this offering go from ${brandName()}'s own address instead${autoSend ? ", including the first emails that \"Send automatically\" sends" : ""}.`]
      : []),
    "Your emails, companies and replies are kept, and other offerings keep their mailboxes.",
  ];
}

export function MailboxBannerView({ mailbox, running, lines, action }: { mailbox: SenderMailboxView; running: number; lines: string[]; action: () => Promise<AiActionState> }) {
  const disconnect = (
    <ActivateButton action={action} lines={lines} label="Disconnect" title={`Disconnect ${mailbox.fromEmail}?`} pendingText="Disconnecting..." cancelLabel="Keep it" variant="outline" />
  );
  if (mailbox.status !== "verified") return disconnect;
  return (
    <section aria-label="Connected mailbox" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-success/30 bg-success/10 p-4">
      <div className="flex min-w-0 items-start gap-3">
        <MailCheck className="mt-0.5 size-5 shrink-0 text-success" aria-hidden="true" />
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="font-semibold break-words">Connected to {mailbox.fromEmail}</p>
          <p className="text-sm">{running > 0 ? "Your campaign emails are sent from this address." : "Your campaign emails will be sent from this address. Nothing goes out until you start a campaign."}</p>
          {mailbox.lastError ? <p className="text-sm text-destructive">{mailbox.lastError}</p> : null}
        </div>
      </div>
      {disconnect}
    </section>
  );
}

export async function MailboxBanner({
  businessId,
  workspaceId,
  mailbox,
  action,
}: {
  businessId: string;
  workspaceId: string;
  mailbox: SenderMailboxView | null;
  action: () => Promise<AiActionState>;
}) {
  if (!mailbox) return null;
  const [running, platform, autoSend] = await Promise.all([runningCampaignCount(workspaceId), platformSender(), getAutoSend(businessId)]);
  return <MailboxBannerView mailbox={mailbox} running={running} lines={disconnectLines({ mailbox, running, platformSends: platform !== null, autoSend })} action={action} />;
}
