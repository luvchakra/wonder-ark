import { createAdminClient } from "@cofounderai/core/db/admin";
import { getConnectedChannelAccountByExternalId } from "../channel-accounts/queries";
import { recordInteraction } from "../interactions/mutations";
import { sendCrmChannelMessage } from "../channel-accounts/send-message";
import { maybeSendInstantAcknowledgement, type AckOutcome } from "../instant-reply/acknowledgement";

export type SocialProvider = "instagram" | "facebook_messenger";

export type IngestSocialResult =
  | { ok: true; interactionId: string; conversationId: string; acknowledgement: AckOutcome | { status: "error"; error: string } }
  | { ok: false; reason: "unknown_external_account_id"; provider: SocialProvider; externalAccountId: string }
  | { ok: false; reason: "empty_message" };

/**
 * CRM-08.2/08.3's webhook ingest for the new provider-neutral model (`crm.interaction`/
 * `crm.conversation`), replacing `tickets/ingest-inbound-message.ts#ingestInboundCrmMessage()`
 * for Instagram DM and Facebook Messenger specifically -- the same one-story-at-a-time
 * retirement pattern CRM-07.3 already applied to WhatsApp (docs/design/
 * crm-backlog-audit.md's retirement table).
 *
 * Deliberately reuses `crm.channel_accounts` (unretired for these two providers -- no
 * story in the required sequence charters a new `channel_connection`-based connect flow
 * for Instagram/Facebook, and CRM-08.2/08.3's own acceptance criteria only ask for the
 * inbound mapping, not a new connection mechanism) purely as the webhook's own tenant
 * resolution lookup (`getConnectedChannelAccountByExternalId()`, already admin-scoped for
 * exactly this "no session" reason) -- once the owning business is known, everything
 * downstream (`recordInteraction()`) writes to the new model, not `crm.tickets`.
 *
 * CRM-INSTANT-ACK-01: the account's `instant_reply_mode` is honoured again, in its one
 * offered form -- "Instant acknowledgment, then human" sends the business's own fixed
 * acknowledgement once per contact per 24 hours through the Meta Send API
 * (`sendCrmChannelMessage()`), and the conversation stays with a person
 * (`instant-reply/acknowledgement.ts`). No AI drafts or sends anything on ingest.
 * Auto-routing on ingest is still the same already-accepted gap CRM-07.3/07.4 left for
 * WhatsApp (CRM-06.3's own "Conversation Assignment" is manual/audited, not
 * rule-based-on-ingest).
 */
export async function ingestInboundSocialMessage(input: {
  provider: SocialProvider;
  externalAccountId: string;
  senderHandle: string;
  text: string;
  /** Meta's own message id: a redelivered webhook finds the row it already wrote. */
  externalMessageId?: string;
  occurredAt?: string;
  authorizedAccountIds: string[];
}): Promise<IngestSocialResult> {
  const senderHandle = input.senderHandle.trim();
  const text = input.text.trim();
  if (!senderHandle || !text) return { ok: false, reason: "empty_message" };

  const account = await getConnectedChannelAccountByExternalId(input.provider, input.externalAccountId, input.authorizedAccountIds);
  if (!account) {
    return { ok: false, reason: "unknown_external_account_id", provider: input.provider, externalAccountId: input.externalAccountId };
  }

  const crmAdmin = createAdminClient({ schema: "crm" });
  const coreAdmin = createAdminClient({ schema: "core" });

  // CRM-08.2/08.3's own acceptance criteria, in order: map to interaction + conversation
  // (this call), reuse party matching (recordInteraction()'s own CRM-06.4 hierarchy,
  // triggered because externalActorId is set and no partyId is given -- there's no phone/
  // email to match on for either provider, so it resolves via a prior interaction/
  // conversation_participant or stays party-less, same as an unresolved WhatsApp sender),
  // add requires_response as needed (recordInteraction()'s own CRM-09.1 rules engine).
  // `channelAccountId` is which connected account a reply must go out from (messaging.ts).
  const interaction = await recordInteraction(
    account.business_id,
    {
      channel: input.provider,
      externalActorId: senderHandle,
      externalMessageId: input.externalMessageId,
      direction: "inbound",
      occurredAt: input.occurredAt,
      contentExcerpt: text,
      sourceModule: input.provider,
      metadata: { channelAccountId: account.id },
    },
    { crm: crmAdmin, core: coreAdmin },
  );

  let acknowledgement: AckOutcome | { status: "error"; error: string };
  try {
    acknowledgement = await maybeSendInstantAcknowledgement({
      businessId: account.business_id,
      channel: input.provider,
      mode: account.instant_reply_mode,
      inbound: interaction,
      clients: { crm: crmAdmin, core: coreAdmin },
      send: (ackText) => sendCrmChannelMessage(input.provider, account.external_account_id, account.accessTokenEncrypted, senderHandle, ackText),
    });
  } catch (err) {
    acknowledgement = { status: "error", error: err instanceof Error ? err.message : String(err) };
  }

  return { ok: true, interactionId: interaction.id, conversationId: interaction.conversation_id, acknowledgement };
}

export type IngestInstagramCommentResult =
  | { ok: true; interactionId: string; conversationId: string }
  | { ok: false; reason: "unknown_external_account_id"; externalAccountId: string }
  | { ok: false; reason: "empty_comment" };

/**
 * CRM-08.4's "Instagram Comment / Private Reply Recovery": a public comment on a
 * business's own Instagram post/reel, mapped onto the same `interaction`/`conversation`
 * model as a DM (`interaction_type: "comment"` is the only thing distinguishing it from
 * one) rather than a parallel comments table -- CRM-01.5's own "provider-neutral"
 * principle applies exactly as it did for the channel-specific detail (Instagram comment
 * id/media id) other interactions already carry in `metadata`.
 *
 * "CRM identifies comment as reply-needed" (this story's own acceptance criterion) is
 * satisfied by the same CRM-09.3 intent classifier every inbound interaction already gets
 * (channel-independent, unlike `requires_response`, which stays false for a comment: most
 * are praise or tags, and flagging each as *needing* a reply would bury the messages that
 * do). It can still be answered privately (messaging.ts). A high-commercial-intent
 * comment is surfaced instead via its own UI treatment on the Conversations page
 * (conversations/page.tsx), independent of `requires_response` -- including the one-click
 * lead/opportunity/task conversions CRM-09.5 already built, satisfying this story's own
 * "create a response opportunity" goal without a second parallel mechanism.
 */
export async function ingestInboundInstagramComment(input: {
  externalAccountId: string;
  commentId: string;
  mediaId: string | null;
  senderHandle: string;
  text: string;
  occurredAt?: string;
  authorizedAccountIds: string[];
}): Promise<IngestInstagramCommentResult> {
  const senderHandle = input.senderHandle.trim();
  const text = input.text.trim();
  if (!senderHandle || !text) return { ok: false, reason: "empty_comment" };

  const account = await getConnectedChannelAccountByExternalId("instagram", input.externalAccountId, input.authorizedAccountIds);
  if (!account) return { ok: false, reason: "unknown_external_account_id", externalAccountId: input.externalAccountId };

  const crmAdmin = createAdminClient({ schema: "crm" });
  const coreAdmin = createAdminClient({ schema: "core" });

  const interaction = await recordInteraction(
    account.business_id,
    {
      channel: "instagram",
      externalActorId: senderHandle,
      externalMessageId: input.commentId,
      interactionType: "comment",
      direction: "inbound",
      occurredAt: input.occurredAt,
      contentExcerpt: text,
      requiresResponse: false,
      sourceModule: "instagram",
      metadata: { channelAccountId: account.id, ...(input.mediaId ? { mediaId: input.mediaId } : {}) },
    },
    { crm: crmAdmin, core: coreAdmin },
  );

  return { ok: true, interactionId: interaction.id, conversationId: interaction.conversation_id };
}
