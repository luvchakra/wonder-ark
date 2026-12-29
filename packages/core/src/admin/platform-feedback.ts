import { z } from "zod";
import { createAdminClient } from "../db/admin";
import { createClient } from "../db/server";
import type { FeedbackKind } from "../feedback/submit";
import { requireSuperadmin } from "../rbac/platform-admin";

/**
 * PLATFORM-P1-19.1: the portal's side of user feedback. Reads use the service role, because the
 * sender's name and business belong to other customers; the switch goes through
 * platform.set_feedback_enabled(), which re-checks the superadmin and writes the audit log.
 */
export const FEEDBACK_PAGE_SIZE = 50;

export type FeedbackEntry = {
  id: string;
  kind: FeedbackKind;
  message: string;
  page: string | null;
  createdAt: string;
  /** Null once the sender's account is deleted. */
  sender: { name: string | null; email: string | null } | null;
  businessName: string | null;
  /** Its WonderApps ticket (PLATFORM-P1-19.3), or null while it has none. */
  ticket: string | null;
};

type FeedbackRow = { id: string; kind: FeedbackKind; user_id: string | null; business_id: string | null; message: string; page: string | null; created_at: string; ticket_number: string | null };
const COLUMNS = "id, kind, user_id, business_id, message, page, created_at, ticket_number";

export async function listFeedback(page = 1): Promise<{ enabled: boolean; total: number; entries: FeedbackEntry[] }> {
  await requireSuperadmin();
  const platform = createAdminClient({ schema: "platform" });
  const from = (page - 1) * FEEDBACK_PAGE_SIZE;
  const [settings, count, list] = await Promise.all([
    platform.from("feedback_settings").select("enabled").single(),
    platform.from("user_feedback").select("id", { count: "exact", head: true }),
    platform
      .from("user_feedback")
      .select(COLUMNS)
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, from + FEEDBACK_PAGE_SIZE - 1),
  ]);
  if (settings.error) throw settings.error;
  if (count.error) throw count.error;
  if (list.error) throw list.error;

  return { enabled: settings.data.enabled === true, total: count.count ?? 0, entries: await toEntries((list.data ?? []) as FeedbackRow[]) };
}

/** One message, for the link on its ticket. Null when there is no such message. */
export async function getFeedback(id: string): Promise<FeedbackEntry | null> {
  await requireSuperadmin();
  if (!z.string().uuid().safeParse(id).success) return null;
  const { data, error } = await createAdminClient({ schema: "platform" }).from("user_feedback").select(COLUMNS).eq("id", id).maybeSingle();
  if (error) throw error;
  return data ? (await toEntries([data as FeedbackRow]))[0]! : null;
}

async function toEntries(rows: FeedbackRow[]): Promise<FeedbackEntry[]> {
  const core = createAdminClient({ schema: "core" });
  const userIds = [...new Set(rows.flatMap((r) => r.user_id ?? []))];
  const businessIds = [...new Set(rows.flatMap((r) => r.business_id ?? []))];
  const [users, businesses] = await Promise.all([
    userIds.length > 0 ? core.from("user_profiles").select("id, full_name, email").in("id", userIds) : { data: [], error: null },
    businessIds.length > 0 ? core.from("businesses").select("id, name").in("id", businessIds) : { data: [], error: null },
  ]);
  if (users.error) throw users.error;
  if (businesses.error) throw businesses.error;
  const userById = new Map((users.data ?? []).map((u) => [u.id as string, { name: u.full_name as string | null, email: u.email as string | null }]));
  const businessById = new Map((businesses.data ?? []).map((b) => [b.id as string, b.name as string]));

  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    message: r.message,
    page: r.page,
    createdAt: r.created_at,
    sender: r.user_id ? (userById.get(r.user_id) ?? { name: null, email: null }) : null,
    businessName: r.business_id ? (businessById.get(r.business_id) ?? null) : null,
    ticket: r.ticket_number,
  }));
}

const switchSchema = z.object({
  enabled: z.boolean(),
  reason: z.string().trim().min(1, "A reason is required.").max(500, "Reason must be 500 characters or fewer."),
});

export async function setFeedbackEnabled(input: z.input<typeof switchSchema>): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireSuperadmin();
  const parsed = switchSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const platform = await createClient({ schema: "platform" });
  const { error } = await platform.rpc("set_feedback_enabled", { p_enabled: parsed.data.enabled, p_reason: parsed.data.reason });
  return error ? { ok: false, error: error.message } : { ok: true };
}
