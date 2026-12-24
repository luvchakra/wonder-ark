"use server";

import { businessPath } from "@/lib/business-path";
import { revalidatePath } from "next/cache";
import { assignEntity } from "@cofounderai/module-crm/lib/assignment/mutations";
import { sendWhatsAppReply, sendWhatsAppMedia, sendWhatsAppTemplate } from "@cofounderai/module-crm/lib/whatsapp/messaging";
import { sendSocialReply } from "@cofounderai/module-crm/lib/social/messaging";
import { checkResponseQuality, type ResponseQualityFlag } from "@cofounderai/module-crm/lib/conversations/response-quality";
import { markInteractionNotActionable } from "@cofounderai/module-crm/lib/interactions/mutations";
import { convertInteractionToLead, convertInteractionToOpportunity, convertInteractionToTask } from "@cofounderai/module-crm/lib/interactions/conversion-actions";
import { addConversationProduct, createOutOfStockWaitlist, removeConversationProduct } from "@cofounderai/module-crm/lib/conversations/products";
import { generateConversationSummary, type ConversationSummaryResult } from "@cofounderai/module-crm/lib/ai/conversation-summary";
import { generateReplyDraft, type StoredReplyDraft } from "@cofounderai/module-crm/lib/ai/reply-draft";

/** CRM-06.3's assign/reassign action -- ownerId "" unassigns (assignEntity treats
 * null the same as an explicit unassign). */
export async function assignConversationAction(businessId: string, conversationId: string, formData: FormData): Promise<void> {
  const ownerId = String(formData.get("ownerId") || "") || null;
  await assignEntity(businessId, "conversation", conversationId, ownerId);
  revalidatePath(`${await businessPath(businessId)}/crm/conversations`);
}

/** CRM-09.1's "user can mark not actionable" -- a false positive from the deterministic
 * rules engine (or a caller's own classification) that a human has decided doesn't
 * actually need a reply. */
export async function markInteractionNotActionableAction(businessId: string, interactionId: string): Promise<void> {
  await markInteractionNotActionable(businessId, interactionId);
  revalidatePath(`${await businessPath(businessId)}/crm/conversations`);
}

/**
 * CRM-08.4's "create a response opportunity" for a high-intent Instagram comment -- the same
 * one-click conversions the Lost Business Queue has, reusing CRM-09.5's mutations directly rather than duplicating them).
 */
export async function createLeadFromInteractionAction(businessId: string, interactionId: string): Promise<void> {
  await convertInteractionToLead(businessId, interactionId);
  revalidatePath(`${await businessPath(businessId)}/crm/conversations`);
}

export async function createOpportunityFromInteractionAction(businessId: string, interactionId: string): Promise<void> {
  await convertInteractionToOpportunity(businessId, interactionId);
  revalidatePath(`${await businessPath(businessId)}/crm/conversations`);
}

export async function createTaskFromInteractionAction(businessId: string, interactionId: string): Promise<void> {
  await convertInteractionToTask(businessId, interactionId);
  revalidatePath(`${await businessPath(businessId)}/crm/conversations`);
}

/**
 * CRM-09.7: "optionally flag" -- returns whatever issues the check found (possibly
 * none) for the composer's own UI to show; never blocks or alters the send action
 * itself, so "no autonomous send" holds regardless of the result.
 */
export async function checkResponseQualityAction(businessId: string, conversationId: string, draftText: string): Promise<{ flags: ResponseQualityFlag[] } | { error: string }> {
  try {
    return await checkResponseQuality(businessId, conversationId, draftText);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not check this reply." };
  }
}

/** CRM-10.2's "associate product references to conversation" write side. */
export async function addConversationProductAction(businessId: string, conversationId: string, formData: FormData): Promise<void> {
  const itemId = String(formData.get("itemId") || "");
  if (!itemId) return;
  const quantityRaw = String(formData.get("quantity") || "").trim();
  const quantity = quantityRaw ? Number(quantityRaw) : null;
  await addConversationProduct(businessId, conversationId, itemId, quantity);
  revalidatePath(`${await businessPath(businessId)}/crm/conversations`);
}

export async function removeConversationProductAction(businessId: string, conversationId: string, productInterestId: string): Promise<void> {
  await removeConversationProduct(businessId, conversationId, productInterestId);
  revalidatePath(`${await businessPath(businessId)}/crm/conversations`);
}

/** CRM-10.3's "Out-of-Stock Opportunity" -- offered only when the item's own live
 * availability reads exactly 0 (page.tsx's own gating). */
export async function createWaitlistAction(businessId: string, productInterestId: string): Promise<void> {
  await createOutOfStockWaitlist(businessId, productInterestId);
  revalidatePath(`${await businessPath(businessId)}/crm/conversations`);
}

/** CRM-12.2's "Generate summary" button, scoped to one conversation's own message
 * history. Caches on `crm.conversation_summary` (generateConversationSummary()'s own
 * input-hash check), so `revalidatePath` here just keeps the server-rendered
 * `generatedAt` timestamp in sync with what the client just received. */
export async function generateConversationSummaryAction(businessId: string, conversationId: string): Promise<ConversationSummaryResult | { error: string }> {
  try {
    const result = await generateConversationSummary(businessId, conversationId);
    revalidatePath(`${await businessPath(businessId)}/crm/conversations`);
    return result;
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not generate a summary." };
  }
}

/** PLATFORM-P1-12.1: "Draft with AI" -- writes (or returns the cached) draft for the latest
 * customer message. Draft only; the person still sends. A failure says what failed (AI
 * switched off, no key, provider down) rather than showing a generic error. */
export async function generateReplyDraftAction(businessId: string, interactionId: string): Promise<StoredReplyDraft | { error: string }> {
  try {
    return await generateReplyDraft(businessId, interactionId);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not draft a reply." };
  }
}

export type SendWhatsAppReplyActionState = { error: string } | null;

/** CRM-07.6/07.7: sends a free-form WhatsApp reply, or surfaces the 24-hour-window
 * error (with a hint to use a template instead, CRM-07.8) rather than throwing --
 * `useActionState`'s established pattern in this codebase for a form whose failure is
 * an ordinary, expected outcome (see the WhatsApp connect form, CRM-07.2). */
export async function sendWhatsAppReplyAction(businessId: string, conversationId: string, _prevState: SendWhatsAppReplyActionState, formData: FormData): Promise<SendWhatsAppReplyActionState> {
  const text = String(formData.get("text") || "").trim();
  if (!text) return { error: "Enter a message to send." };

  const result = await sendWhatsAppReply(businessId, conversationId, text);
  if (!result.ok) return { error: result.error };

  revalidatePath(`${await businessPath(businessId)}/crm/conversations`);
  return null;
}

/** CRM-META-APP-01: a person's reply on an Instagram or Messenger conversation. */
export async function sendSocialReplyAction(businessId: string, conversationId: string, _prevState: SendWhatsAppReplyActionState, formData: FormData): Promise<SendWhatsAppReplyActionState> {
  const text = String(formData.get("text") || "").trim();
  if (!text) return { error: "Enter a message to send." };

  const result = await sendSocialReply(businessId, conversationId, text);
  if (!result.ok) return { error: result.error };

  revalidatePath(`${await businessPath(businessId)}/crm/conversations`);
  return null;
}

export type SendWhatsAppMediaActionState = { error: string } | null;

/** Row 77's "CRM-07.6 media expansion": same window-gated shape as the text reply
 * action above, just for `sendWhatsAppMedia()`. */
export async function sendWhatsAppMediaAction(businessId: string, conversationId: string, _prevState: SendWhatsAppMediaActionState, formData: FormData): Promise<SendWhatsAppMediaActionState> {
  const mediaUrl = String(formData.get("mediaUrl") || "").trim();
  if (!mediaUrl) return { error: "Enter an image URL to send." };
  const caption = String(formData.get("caption") || "").trim() || null;

  const result = await sendWhatsAppMedia(businessId, conversationId, mediaUrl, caption);
  if (!result.ok) return { error: result.error };

  revalidatePath(`${await businessPath(businessId)}/crm/conversations`);
  return null;
}

export type SendWhatsAppTemplateActionState = { error: string } | null;

/** CRM-07.8: the send path that still works once CRM-07.7's window has closed --
 * `variables` is one comma-separated field rather than a dynamic per-template input
 * list, a deliberate simplification (the count is validated against the template's own
 * `variable_count` server-side either way, so a mismatch surfaces as this action's own
 * error rather than a raw Graph API one). */
export async function sendWhatsAppTemplateAction(businessId: string, conversationId: string, _prevState: SendWhatsAppTemplateActionState, formData: FormData): Promise<SendWhatsAppTemplateActionState> {
  const templateId = String(formData.get("templateId") || "");
  if (!templateId) return { error: "Choose a template." };
  const variablesRaw = String(formData.get("variables") || "").trim();
  const variables = variablesRaw ? variablesRaw.split(",").map((v) => v.trim()) : [];

  const result = await sendWhatsAppTemplate(businessId, conversationId, templateId, variables);
  if (!result.ok) return { error: result.error };

  revalidatePath(`${await businessPath(businessId)}/crm/conversations`);
  return null;
}
