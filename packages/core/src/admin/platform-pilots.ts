import { z } from "zod";
import { hashPilotToken, newPilotToken } from "../auth/pilot-access";
import { createAdminClient } from "../db/admin";
import { createClient } from "../db/server";
import { requireSuperadmin } from "../rbac/platform-admin";
import { SITE_URL } from "../site";

/** PLATFORM-P1-21.3: the portal's side of pilot invites. Reads use the service role, because
 * the tables are closed to every signed-in user; writes go through functions that check the
 * superadmin again. */
export type PilotInvite = {
  id: string;
  label: string;
  uses: number;
  maxUses: number | null;
  expiresAt: string | null;
  createdAt: string;
  status: "on" | "off" | "ended" | "full";
};
export type PilotUser = { id: string; email: string; name: string | null; invite: string; joinedAt: string };

/** The newest this many pilot users are listed; `total` counts them all. */
export const PILOT_USERS_SHOWN = 200;

type InviteRow = { id: string; label: string; uses: number; max_uses: number | null; expires_at: string | null; revoked_at: string | null; created_at: string };

function statusOf(row: InviteRow, now = Date.now()): PilotInvite["status"] {
  if (row.revoked_at) return "off";
  if (row.expires_at && Date.parse(row.expires_at) <= now) return "ended";
  return row.max_uses !== null && row.uses >= row.max_uses ? "full" : "on";
}

export async function listPilots(): Promise<{ invites: PilotInvite[]; users: PilotUser[]; total: number }> {
  await requireSuperadmin();
  const platform = createAdminClient({ schema: "platform" });
  const [invites, count, users] = await Promise.all([
    platform.from("pilot_invites").select("id, label, uses, max_uses, expires_at, revoked_at, created_at").order("created_at", { ascending: false }),
    platform.from("pilot_users").select("user_id", { count: "exact", head: true }),
    platform.from("pilot_users").select("user_id, invite_id, created_at").order("created_at", { ascending: false }).limit(PILOT_USERS_SHOWN),
  ]);
  for (const { error } of [invites, count, users]) if (error) throw error;
  const inviteRows = (invites.data ?? []) as InviteRow[];
  const labels = new Map(inviteRows.map((row) => [row.id, row.label]));

  const rows = (users.data ?? []) as { user_id: string; invite_id: string; created_at: string }[];
  const profiles = rows.length
    ? await createAdminClient({ schema: "core" }).from("user_profiles").select("id, full_name, email").in("id", rows.map((row) => row.user_id))
    : { data: [], error: null };
  if (profiles.error) throw profiles.error;
  const profileById = new Map((profiles.data ?? []).map((p) => [p.id as string, p as { full_name: string | null; email: string | null }]));

  return {
    invites: inviteRows.map((row) => ({
      id: row.id,
      label: row.label,
      uses: row.uses,
      maxUses: row.max_uses,
      expiresAt: row.expires_at,
      createdAt: row.created_at,
      status: statusOf(row),
    })),
    users: rows.map((row) => ({
      id: row.user_id,
      email: profileById.get(row.user_id)?.email ?? "Unknown address",
      name: profileById.get(row.user_id)?.full_name ?? null,
      invite: labels.get(row.invite_id) ?? "Unknown link",
      joinedAt: row.created_at,
    })),
    total: count.count ?? 0,
  };
}

const createSchema = z.object({
  label: z.string().trim().min(1, "Say who the link is for.").max(100, "Keep the name to 100 characters or fewer."),
  maxUses: z
    .string()
    .trim()
    .refine((v) => v === "" || (/^\d{1,4}$/.test(v) && Number(v) >= 1 && Number(v) <= 1000), "The limit must be between 1 and 1000.")
    .transform((v) => (v === "" ? null : Number(v))),
  /** A date from the browser's picker. The link works to the end of that day, India time. */
  lastDay: z
    .string()
    .trim()
    .refine((v) => v === "" || (/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))), "Not a valid date.")
    .transform((v) => (v === "" ? null : `${v}T23:59:59+05:30`))
    .refine((v) => v === null || Date.parse(v) > Date.now(), "The last day can't be in the past."),
});
export type CreatePilotInviteInput = z.input<typeof createSchema>;

/** The link is returned once and can't be read again: only its hash is kept. */
export async function createPilotInvite(input: CreatePilotInviteInput): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  await requireSuperadmin();
  const parsed = createSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const token = newPilotToken();
  const { error } = await (await createClient({ schema: "platform" })).rpc("create_pilot_invite", {
    p_token_hash: hashPilotToken(token),
    p_label: parsed.data.label,
    p_max_uses: parsed.data.maxUses,
    p_expires_at: parsed.data.lastDay,
  });
  return error ? { ok: false, error: error.message } : { ok: true, url: `${SITE_URL}/invite/pilot/${token}` };
}

export async function revokePilotInvite(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireSuperadmin();
  if (!z.string().uuid().safeParse(id).success) return { ok: false, error: "Unknown link." };
  const { error } = await (await createClient({ schema: "platform" })).rpc("revoke_pilot_invite", { p_id: id });
  return error ? { ok: false, error: error.message } : { ok: true };
}
