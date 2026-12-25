import { createHash } from "node:crypto";

/** The key that makes a redelivered emailed reply recognisable: its Message-ID, or else a
 * hash of who sent it, what it says and the day. Stored in `provider_message_id`, under a
 * unique index, by Discovery's replies (DISC-CAMP-P0-04.2) and Service's (ARK-38). */
export function inboundEmailKey(email: { from: string; subject?: string | null; text: string; messageId?: string | null }, now: Date): string {
  const id = email.messageId?.trim();
  if (id) return `id:${id.slice(0, 400)}`;
  const day = now.toISOString().slice(0, 10);
  return `content:${createHash("sha256").update(`${email.from}\u0000${email.subject ?? ""}\u0000${email.text}\u0000${day}`).digest("hex")}`;
}
