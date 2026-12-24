import { requireModule } from "@cofounderai/core/licensing/queries";
import { requirePermission } from "@cofounderai/core/rbac/require-permission";
import { writeAuditLog } from "@cofounderai/core/audit/mutations";
import { createClient } from "../../db/server";
import { sendCrmChannelMessage } from "../channel-accounts/send-message";
import { attachOutboundMessageId, markInteractionFailed, recordInteraction } from "../interactions/mutations";
import { getConversationById } from "../interactions/queries";
import { computeSocialReplyWindow } from "./reply-window";
import type { SocialProvider } from "./ingest-inbound-message";

export type SendSocialReplyResult = { ok: true; interactionId: string } | { ok: false; error: string };

/** Meta's own limits: Instagram counts bytes, Messenger characters. */
function lengthProblem(channel: SocialProvider, text: string): string | null {
  if (channel === "instagram" && Buffer.byteLength(text, "utf8") > 1000) return "Instagram messages can be about 1,000 characters at most. Shorten it and send again.";
  if (channel === "facebook_messenger" && text.length > 2000) return "Messenger messages can be 2,000 characters at most. Shorten it and send again.";
  return null;
}

/**
 * CRM-META-APP-01: sends a person's reply on an Instagram or Messenger conversation. Same
 * shape as `sendWhatsAppReply()`: the window is checked first, the reply is recorded before
 * the network call, and a refusal leaves it on the timeline as failed, never as sent.
 *
 * It goes out from the account the customer wrote to. A conversation recorded before that was
 * noted falls back to the business's only connected account; with several, it refuses rather
 * than guess.
 */
export async function sendSocialReply(businessId: string, conversationId: string, text: string): Promise<SendSocialReplyResult> {
  await requireModule(businessId, "crm");
  await requirePermission(businessId, "crm_messages.send");

  const conversation = await getConversationById(businessId, conversationId);
  if (!conversation) return { ok: false, error: "This conversation wasn't found." };
  const channel = conversation.primary_channel;
  if (channel !== "instagram" && channel !== "facebook_messenger") return { ok: false, error: "This conversation isn't on Instagram or Messenger." };

  const tooLong = lengthProblem(channel, text);
  if (tooLong) return { ok: false, error: tooLong };

  const window = computeSocialReplyWindow(conversation.interactions, new Date());
  if (window.kind === "closed") return { ok: false, error: "Meta's time limit for replying to this conversation has passed." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data: accounts, error: accountsError } = await supabase
    .from("channel_accounts")
    .select("id, external_account_id, access_token_encrypted")
    .eq("business_id", businessId)
    .eq("provider", channel)
    .eq("status", "connected");
  if (accountsError) throw accountsError;
  const receivedBy = (window.source.metadata as { channelAccountId?: string } | null)?.channelAccountId;
  const account = receivedBy ? accounts?.find((a) => a.id === receivedBy) : accounts?.length === 1 ? accounts[0] : undefined;
  if (!account) return { ok: false, error: "The account this customer wrote to isn't connected. Connect it on CRM → Channels." };

  const attemptId = crypto.randomUUID();
  const interaction = await recordInteraction(businessId, {
    conversationId,
    partyId: conversation.party_id,
    channel,
    externalActorId: window.recipientHandle,
    direction: "outbound",
    contentExcerpt: text,
    // One private reply per comment is Meta's rule: keyed to the comment, so a double-click
    // finds the first attempt instead of sending again.
    clientDedupeKey: window.kind === "private_reply" ? `private_reply:${window.commentId}` : attemptId,
    metadata: { attemptId, channelAccountId: account.id, ...(window.kind === "private_reply" ? { privateReplyTo: window.commentId } : {}) },
  });

  if ((interaction.metadata as { attemptId?: string }).attemptId !== attemptId) {
    return { ok: false, error: "A private reply to this comment was already sent. Meta allows only one." };
  }

  const sent = await sendCrmChannelMessage(
    channel,
    account.external_account_id,
    account.access_token_encrypted,
    window.kind === "private_reply" ? { commentId: window.commentId } : window.recipientHandle,
    text,
  );
  if (!sent.ok) {
    await markInteractionFailed(businessId, interaction.id, sent.error);
    return { ok: false, error: sent.error };
  }
  if (sent.providerMessageId) await attachOutboundMessageId(businessId, interaction.id, sent.providerMessageId);

  await writeAuditLog({
    businessId,
    actorId: user?.id ?? null,
    action: "crm_interaction.sent",
    entityType: "crm_interaction",
    entityId: interaction.id,
    after: { conversationId, channel, kind: window.kind === "private_reply" ? "private_reply" : "free_form" },
  });
  return { ok: true, interactionId: interaction.id };
}
