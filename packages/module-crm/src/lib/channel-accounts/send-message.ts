import { decryptApiKey } from "@cofounderai/core/crypto/api-key";
import { TEST_SITE_NOT_SENT, isTestSite } from "@cofounderai/core/lib/test-site";
import { GRAPH_API_BASE, readGraphError } from "../meta/graph";
import type { ChannelProvider } from "./types";

export type SendResult = { ok: true; providerMessageId: string | null } | { ok: false; error: string };

/** Meta's code for an access token that expired or was revoked. */
const INVALID_TOKEN = 190;

/**
 * Sends one outbound message through a connected account's own Send API
 * (docs/design/crm-module-design.md Part A, A3) -- WhatsApp Cloud API and the Meta
 * Messenger/Instagram Send API are both REST-over-HTTPS with a bearer token, so one
 * function covers all three; Google Business Messages is explicitly out of this
 * pass's scope (see docs/design/crm-module-design.md's own P1 sequencing -- "lower
 * volume... sequence after those three are solid") and returns a clear "not
 * implemented" result rather than silently doing nothing.
 *
 * `recipientHandle` is a person's id, or for CRM-08.4's private reply `{ commentId }`: Meta
 * then opens the chat with whoever wrote that Instagram comment.
 */
export async function sendCrmChannelMessage(
  provider: ChannelProvider,
  externalAccountId: string,
  accessTokenEncrypted: string,
  recipientHandle: string | { commentId: string },
  text: string,
): Promise<SendResult> {
  if (provider === "google_business_messages") {
    return { ok: false, error: "Google Business Messages sending isn't implemented yet." };
  }
  if (isTestSite()) return { ok: false, error: TEST_SITE_NOT_SENT };

  const accessToken = decryptApiKey(accessTokenEncrypted);
  const isWhatsApp = provider === "whatsapp_business";
  const url = isWhatsApp ? `${GRAPH_API_BASE}/${externalAccountId}/messages` : `${GRAPH_API_BASE}/me/messages`;
  const recipient = typeof recipientHandle === "string" ? { id: recipientHandle } : { comment_id: recipientHandle.commentId };
  const body = isWhatsApp
    ? { messaging_product: "whatsapp", to: recipientHandle, type: "text", text: { body: text } }
    : { recipient, message: { text }, ...(provider === "facebook_messenger" ? { messaging_type: "RESPONSE" } : {}) };

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const { message, code } = await readGraphError(response);
      if (code === INVALID_TOKEN) return { ok: false, error: "Meta no longer accepts this account's access token. Connect the account again with a new one." };
      return { ok: false, error: `Meta refused the message (status ${response.status}).${message ? ` Meta said: ${message}` : ""}` };
    }
    const sent = (await response.json().catch(() => null)) as { message_id?: string; messages?: { id?: string }[] } | null;
    return { ok: true, providerMessageId: sent?.message_id ?? sent?.messages?.[0]?.id ?? null };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
