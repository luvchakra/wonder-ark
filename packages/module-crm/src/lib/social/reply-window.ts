import type { Interaction } from "../interactions/types";
import { computeWhatsAppWindowStatus } from "../whatsapp/window";

const PRIVATE_REPLY_DAYS = 7;

export type SocialReplyWindow =
  | { kind: "message"; recipientHandle: string; source: ReplySource; expiresAt: string }
  | { kind: "private_reply"; commentId: string; recipientHandle: string; source: ReplySource; expiresAt: string }
  | { kind: "closed" };

type ReplySource = Pick<Interaction, "id" | "metadata">;
type WindowInteraction = Pick<Interaction, "id" | "direction" | "interaction_type" | "occurred_at" | "external_actor_id" | "external_message_id" | "status" | "metadata">;

/**
 * CRM-META-APP-01: what Meta allows on an Instagram or Messenger conversation right now.
 * - An ordinary reply, within 24 hours of the customer's latest direct message.
 * - Otherwise one private reply to an Instagram comment, within 7 days of it. Only one is
 *   ever allowed per comment, so a comment already answered (a failed attempt doesn't count)
 *   no longer offers it.
 */
export function computeSocialReplyWindow(interactions: WindowInteraction[], now: Date): SocialReplyWindow {
  const inbound = interactions
    .filter((i) => i.direction === "inbound" && i.external_actor_id)
    .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));

  const message = inbound.find((i) => i.interaction_type !== "comment");
  if (message) {
    const { withinWindow, expiresAt } = computeWhatsAppWindowStatus(message.occurred_at, now);
    if (withinWindow) return { kind: "message", recipientHandle: message.external_actor_id!, source: message, expiresAt: expiresAt! };
  }

  const answered = new Set(
    interactions.filter((i) => i.direction === "outbound" && i.status !== "failed").map((i) => (i.metadata as { privateReplyTo?: string } | null)?.privateReplyTo),
  );
  const comment = inbound.find((i) => i.interaction_type === "comment" && i.external_message_id && !answered.has(i.external_message_id));
  if (comment) {
    const expiresAt = new Date(new Date(comment.occurred_at).getTime() + PRIVATE_REPLY_DAYS * 24 * 60 * 60 * 1000);
    if (now < expiresAt) {
      return { kind: "private_reply", commentId: comment.external_message_id!, recipientHandle: comment.external_actor_id!, source: comment, expiresAt: expiresAt.toISOString() };
    }
  }
  return { kind: "closed" };
}
