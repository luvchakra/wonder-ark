import type { SocialProvider } from "./ingest-inbound-message";

/** Meta's combined Instagram + Messenger webhook body. A direct message arrives under
 * `entry[].messaging[]`, an Instagram comment under `entry[].changes[]`. */
type MetaWebhookPayload = {
  object?: string;
  entry?: {
    id?: string;
    time?: number;
    messaging?: {
      sender?: { id?: string };
      timestamp?: number;
      message?: { mid?: string; text?: string; is_echo?: boolean; is_deleted?: boolean; attachments?: { type?: string }[] };
    }[];
    changes?: { field?: string; value?: { id?: string; text?: string; from?: { id?: string }; media?: { id?: string } } }[];
  }[];
};

export type MetaSocialEvent =
  | { kind: "message"; externalAccountId: string; senderHandle: string; text: string; externalMessageId?: string; occurredAt?: string }
  | { kind: "comment"; externalAccountId: string; senderHandle: string; text: string; commentId: string; mediaId: string | null; occurredAt?: string };

function isoFrom(epochMs: number | undefined): string | undefined {
  return epochMs && Number.isFinite(epochMs) ? new Date(epochMs).toISOString() : undefined;
}

/** What a message with no text says in the inbox, so a photo is never silently dropped. */
function describeAttachments(attachments: { type?: string }[] | undefined): string | undefined {
  if (!attachments?.length) return undefined;
  const type = attachments[0]?.type?.replaceAll("_", " ") || "attachment";
  return `[${type.charAt(0).toUpperCase()}${type.slice(1)}]`;
}

/** Every account a payload names, for the route to check the signature against. */
export function metaAccountIds(rawPayload: unknown): string[] {
  return ((rawPayload as MetaWebhookPayload | null)?.entry ?? []).flatMap((entry) => entry.id ?? []);
}

/**
 * CRM-META-APP-01: the payload as a flat list of things a customer did. The account's own
 * messages and comments are left out: Meta also reports what the business itself sends (an
 * "echo"), including every reply sent from here, and it must not come back as a customer's.
 */
export function parseMetaSocialPayload(rawPayload: unknown): { provider: SocialProvider; events: MetaSocialEvent[] } {
  const payload = rawPayload as MetaWebhookPayload | null;
  const provider: SocialProvider = payload?.object === "instagram" ? "instagram" : "facebook_messenger";
  const events: MetaSocialEvent[] = [];

  for (const entry of payload?.entry ?? []) {
    const externalAccountId = entry.id;
    if (!externalAccountId) continue;

    for (const { sender, timestamp, message } of entry.messaging ?? []) {
      const text = message?.text || describeAttachments(message?.attachments);
      if (!message || message.is_echo || message.is_deleted || !sender?.id || sender.id === externalAccountId || !text) continue;
      events.push({ kind: "message", externalAccountId, senderHandle: sender.id, text, externalMessageId: message.mid, occurredAt: isoFrom(timestamp) });
    }

    // Facebook Page comments are a separate capability nobody asked for (CRM-08.4).
    if (provider !== "instagram") continue;
    for (const { field, value } of entry.changes ?? []) {
      if (field !== "comments" || !value?.id || !value.from?.id || value.from.id === externalAccountId || !value.text) continue;
      events.push({
        kind: "comment",
        externalAccountId,
        senderHandle: value.from.id,
        text: value.text,
        commentId: value.id,
        mediaId: value.media?.id ?? null,
        // This field's entry time is in seconds, unlike a message's own timestamp.
        occurredAt: isoFrom(entry.time ? entry.time * 1000 : undefined),
      });
    }
  }
  return { provider, events };
}
