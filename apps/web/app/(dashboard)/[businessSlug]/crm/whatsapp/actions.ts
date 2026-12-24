"use server";

import { businessPath } from "@/lib/business-path";
import { revalidatePath } from "next/cache";
import { connectWhatsApp, disconnectChannelConnection, setWhatsAppAiReplyMode, setWhatsAppInstantReplyMode } from "@cofounderai/module-crm/lib/channel-connections/mutations";
import type { InstantReplyMode } from "@cofounderai/module-crm/lib/channel-accounts/types";
import { createWhatsAppTemplate, deactivateWhatsAppTemplate } from "@cofounderai/module-crm/lib/whatsapp/templates";
import { checkWhatsAppConnectionNow } from "@cofounderai/module-crm/lib/whatsapp/health";
import { createClickToChatLink, deactivateClickToChatLink } from "@cofounderai/module-crm/lib/click-to-chat/mutations";

export type WhatsAppConnectActionState = { error: string } | null;

async function whatsappPath(businessId: string) {
  return `${await businessPath(businessId)}/crm/whatsapp`;
}

export type CreateWhatsAppTemplateActionState = { error: string } | null;

/** CRM-07.8: registers a template that's already been created and approved on Meta's
 * side -- this doesn't submit anything to Meta, it's local bookkeeping so the send flow
 * knows the template's name/language/variable count. */
export async function createWhatsAppTemplateAction(businessId: string, _prevState: CreateWhatsAppTemplateActionState, formData: FormData): Promise<CreateWhatsAppTemplateActionState> {
  const name = String(formData.get("name") || "").trim();
  const languageCode = String(formData.get("languageCode") || "").trim();
  const variableCount = Number(formData.get("variableCount") || 0);
  if (!name || !languageCode) return { error: "Template name and language code are both required." };
  if (!Number.isInteger(variableCount) || variableCount < 0) return { error: "Variable count must be a non-negative whole number." };

  try {
    await createWhatsAppTemplate(businessId, { name, languageCode, variableCount });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not save this template." };
  }

  revalidatePath(await whatsappPath(businessId));
  return null;
}

export async function deactivateWhatsAppTemplateAction(businessId: string, templateId: string): Promise<void> {
  await deactivateWhatsAppTemplate(businessId, templateId);
  revalidatePath(await whatsappPath(businessId));
}

export async function connectWhatsAppAction(businessId: string, _prevState: WhatsAppConnectActionState, formData: FormData): Promise<WhatsAppConnectActionState> {
  const phoneNumberId = String(formData.get("phoneNumberId") || "").trim();
  const accessToken = String(formData.get("accessToken") || "").trim();
  const appSecret = String(formData.get("appSecret") || "").trim();
  if (!phoneNumberId || !accessToken || !appSecret) return { error: "Phone number ID, access token and App Secret are all required." };

  const result = await connectWhatsApp(businessId, { phoneNumberId, accessToken, appSecret });
  if (!result.ok) return { error: result.error };

  revalidatePath(await whatsappPath(businessId));
  return null;
}

export async function disconnectWhatsAppAction(businessId: string, connectionId: string): Promise<void> {
  await disconnectChannelConnection(businessId, connectionId);
  revalidatePath(await whatsappPath(businessId));
}

/** CRM-15.5's visible resolution path for a `degraded`/`provider_error` connection --
 * re-verifies the stored token against Meta right now instead of waiting for the
 * periodic health-check cron to get to it. */
export async function checkWhatsAppConnectionNowAction(businessId: string, connectionId: string): Promise<void> {
  await checkWhatsAppConnectionNow(businessId, connectionId);
  revalidatePath(await whatsappPath(businessId));
}

export type CreateClickToChatLinkActionState = { error: string } | null;

/** CRM-07.10: creates a business-owned `wa.me` entry point -- see
 * `createClickToChatLink()`'s own doc comment for the ref-code attribution mechanism. */
export async function createClickToChatLinkAction(businessId: string, _prevState: CreateClickToChatLinkActionState, formData: FormData): Promise<CreateClickToChatLinkActionState> {
  const label = String(formData.get("label") || "").trim();
  const whatsappNumber = String(formData.get("whatsappNumber") || "").trim();
  const message = String(formData.get("message") || "").trim();
  const campaign = String(formData.get("campaign") || "").trim() || null;
  if (!label || !whatsappNumber || !message) return { error: "Label, WhatsApp number, and message are all required." };

  try {
    await createClickToChatLink(businessId, { label, whatsappNumber, message, campaign });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not create this link." };
  }

  revalidatePath(await whatsappPath(businessId));
  return null;
}

export async function deactivateClickToChatLinkAction(businessId: string, linkId: string): Promise<void> {
  await deactivateClickToChatLink(businessId, linkId);
  revalidatePath(await whatsappPath(businessId));
}

/** CRM-INSTANT-ACK-01: WhatsApp's instant-reply setting. */
export async function setWhatsAppInstantReplyModeAction(businessId: string, connectionId: string, mode: InstantReplyMode): Promise<void> {
  await setWhatsAppInstantReplyMode(businessId, connectionId, mode);
  revalidatePath(await whatsappPath(businessId));
}

export type AiReplyModeActionState = { error: string } | { saved: true } | null;

/** PLATFORM-P1-12.5/12.6: "Draft for review" or "Send automatically". The permission check
 * (channel_connections.manage) is in setWhatsAppAiReplyMode() and in the database. */
export async function setAiReplyModeAction(businessId: string, connectionId: string, _prevState: AiReplyModeActionState, formData: FormData): Promise<AiReplyModeActionState> {
  try {
    const result = await setWhatsAppAiReplyMode(businessId, connectionId, String(formData.get("mode") || ""));
    if (!result.ok) return { error: result.error };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not save this setting." };
  }
  revalidatePath(await whatsappPath(businessId));
  return { saved: true };
}
