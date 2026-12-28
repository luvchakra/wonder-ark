import { z } from "zod";
import { createAdminClient } from "../db/admin";
import { requireSuperadmin } from "../rbac/platform-admin";

/** PLATFORM-P1-21.2: the portal's side of the waitlist. Service role, because the table is
 * closed to every signed-in user; each function checks the superadmin itself. */
export const WAITLIST_PAGE_SIZE = 100;

export type WaitlistEntry = { id: string; email: string; createdAt: string };

export async function listWaitlist(page = 1): Promise<{ total: number; entries: WaitlistEntry[] }> {
  await requireSuperadmin();
  const platform = createAdminClient({ schema: "platform" });
  const from = (page - 1) * WAITLIST_PAGE_SIZE;
  const [count, list] = await Promise.all([
    platform.from("waitlist").select("id", { count: "exact", head: true }),
    platform.from("waitlist").select("id, email, created_at").order("created_at", { ascending: false }).order("id").range(from, from + WAITLIST_PAGE_SIZE - 1),
  ]);
  if (count.error) throw count.error;
  if (list.error) throw list.error;
  return {
    total: count.count ?? 0,
    entries: (list.data ?? []).map((row) => ({ id: row.id as string, email: row.email as string, createdAt: row.created_at as string })),
  };
}

export async function removeFromWaitlist(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireSuperadmin();
  if (!z.string().uuid().safeParse(id).success) return { ok: false, error: "Unknown entry." };
  const { error } = await createAdminClient({ schema: "platform" }).from("waitlist").delete().eq("id", id);
  return error ? { ok: false, error: "Couldn't remove it. Try again." } : { ok: true };
}
