import { createHash, randomBytes } from "node:crypto";
import { createAdminClient } from "../db/admin";

/**
 * PLATFORM-P1-21.3: pilot invite links, as the public side uses them. Server-only, with the
 * service role, because visitors are signed out. The database decides
 * (20261228160200_platform_pilot_invites.sql); the portal's side is admin/platform-pilots.ts.
 */
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

export const newPilotToken = () => randomBytes(32).toString("base64url");
export const hashPilotToken = (token: string) => createHash("sha256").update(token).digest("hex");

const platform = () => createAdminClient({ schema: "platform" });

/** Whether a link can still be used. Throws when that can't be checked. */
export async function isPilotInviteOpen(token: string): Promise<boolean> {
  if (!TOKEN.test(token)) return false;
  const { data, error } = await platform().rpc("is_pilot_invite_open", { p_token_hash: hashPilotToken(token) });
  if (error) throw new Error(error.message);
  return data === true;
}

/** Holds a place for `email` for an hour, if the link is good. */
export async function admitPilot(token: string, email: string): Promise<"admitted" | "refused" | "unavailable"> {
  if (!TOKEN.test(token)) return "refused";
  try {
    const { data, error } = await platform().rpc("admit_pilot", { p_token_hash: hashPilotToken(token), p_email: email });
    if (!error) return data === true ? "admitted" : "refused";
    console.error("[pilot] admission failed", error.code ?? "unknown");
  } catch {
    console.error("[pilot] admission failed");
  }
  return "unavailable";
}

/** Whether this address belongs to a pilot user. Never show the answer to a visitor. */
export async function isPilotEmail(email: string): Promise<boolean> {
  try {
    const { data, error } = await platform().rpc("is_pilot_email", { p_email: email });
    return !error && data === true;
  } catch {
    return false;
  }
}
