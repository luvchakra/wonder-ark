import { createAdminClient } from "../db/admin";
import { parseMemberSource } from "./member-source";

/**
 * ARK-84: saves where a new member came from. Server-only, with the service role: callers pass
 * the id of the account just created, or of the person signed in. The database writes it once,
 * only for an account made in the last 24 hours. Never throws and never logs what was sent: a
 * sign-up must not depend on it, and the member is then counted as "unknown".
 */
export async function recordMemberSource(userId: string, raw: unknown): Promise<boolean> {
  try {
    const sent = parseMemberSource(raw);
    const { error } = await createAdminClient({ schema: "platform" }).rpc("record_member_source", {
      p_user: userId,
      p_source: sent?.source ?? null,
      p_medium: sent?.medium ?? null,
      p_campaign: sent?.campaign ?? null,
      p_landing: sent?.landing ?? null,
    });
    if (!error) return true;
    console.error(`[member-source] not saved code=${error.code}`);
  } catch {
    console.error("[member-source] not saved");
  }
  return false;
}
