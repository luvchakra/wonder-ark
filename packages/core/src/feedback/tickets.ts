import { z } from "zod";
import type { OpsAlert } from "../admin/platform-health";
import { createAdminClient } from "../db/admin";
import { portalKey } from "../email/portal-emails";
import { SITE_URL } from "../site";
import type { FeedbackKind } from "./submit";

/**
 * PLATFORM-P1-19.3: hands each saved message to the WonderApps ticket system, where it becomes a
 * customer ticket. It runs after the sender was thanked, and again in the daily health job for
 * anything left over, so nobody waits for it or sees its errors. The message's own id is always
 * the `ref`, so sending twice makes one ticket.
 *
 * Only the live site calls it, and only messages sent while platform.feedback_settings
 * .tickets_enabled is on. No name, email, user or business is sent: the link leads back to the
 * message here, behind the admin sign-in. The text is a customer's words, never an instruction.
 */
const TICKETS_URL = "https://wonderapps.biz/api/customer-tickets";
const TIMEOUT_MS = 8_000;
const BATCH = 20;
/** No new call is started after this, so a slow portal can't hold a request open. */
const RUN_MS = 30_000;
const GIVE_UP_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_TEXT = 4_000;

type Row = { id: string; kind: FeedbackKind; message: string; created_at: string; ticket_state: "waiting" | "forget" };

const ticketAnswer = z.object({ ok: z.literal(true), ticket: z.string().min(1).max(40) });
const okAnswer = z.object({ ok: z.literal(true) });

export type HandoverResult = { sent: number; forgotten: number; failed: number; stopped: string | null } | "off";

export async function handOverFeedback(now = new Date()): Promise<HandoverResult> {
  const key = portalKey();
  if (!key) return "off";
  const platform = createAdminClient({ schema: "platform" });
  const settings = await platform.from("feedback_settings").select("tickets_enabled, tickets_paused_until").single();
  if (settings.error) throw new Error(settings.error.message);
  const { tickets_enabled: enabled, tickets_paused_until: pausedUntil } = settings.data as { tickets_enabled: boolean; tickets_paused_until: string | null };
  if (!enabled) return "off";
  const result = { sent: 0, forgotten: 0, failed: 0, stopped: null as string | null };
  if (pausedUntil && Date.parse(pausedUntil) > now.getTime()) return { ...result, stopped: "paused" };

  const list = await platform
    .from("user_feedback")
    .select("id, kind, message, created_at, ticket_state")
    .in("ticket_state", ["waiting", "forget"])
    .order("created_at")
    .limit(BATCH);
  if (list.error) throw new Error(list.error.message);

  // Only while it is still in the state it was read in: an account deleted meanwhile has turned
  // the message into one to forget, and that must win.
  const mark = async (row: Row, values: Record<string, unknown>) => {
    const { error } = await platform.from("user_feedback").update(values).eq("id", row.id).eq("ticket_state", row.ticket_state);
    if (error) throw new Error(error.message);
  };
  const move = (row: Row, state: string, more: Record<string, unknown> = {}) =>
    mark(row, { ticket_state: state, ticket_state_at: new Date().toISOString(), ticket_error: null, ...more });

  const started = Date.now();
  for (const row of (list.data ?? []) as Row[]) {
    if (Date.now() - started > RUN_MS) return { ...result, stopped: "out of time" };
    const forget = row.ticket_state === "forget";
    let problem: string;
    try {
      const response = await call(key, forget ? { forget: row.id } : ticketBody(row));
      if (response.ok) {
        const answer = await response.json();
        if (forget) {
          okAnswer.parse(answer);
          await move(row, "forgotten");
          result.forgotten++;
        } else {
          await move(row, "sent", { ticket_number: ticketAnswer.parse(answer).ticket });
          result.sent++;
        }
        continue;
      }
      problem = String(response.status);
      if (response.status === 400 || response.status === 413) {
        // Our own mistake: the same message would be refused again. The rest may be fine.
        console.error(`[feedback-tickets] ${row.id} refused: ${problem}`);
        await move(row, "failed", { ticket_error: problem });
        result.failed++;
        continue;
      }
      if (response.status === 429) await pause(platform, response.headers.get("retry-after"));
    } catch (error) {
      // Never the answer itself, nor the message.
      problem = error instanceof z.ZodError || error instanceof SyntaxError ? "answer not understood" : "no answer";
    }
    // The portal is away, full or refuses the key, so the rest would fare the same. Leave them.
    // Forgetting is never given up on; a week without success only alerts (feedbackTicketAlerts).
    console.error(`[feedback-tickets] stopped: ${problem}`);
    if (!forget && now.getTime() - Date.parse(row.created_at) > GIVE_UP_MS) {
      await move(row, "failed", { ticket_error: problem });
      result.failed++;
    } else {
      await mark(row, { ticket_error: problem });
    }
    return { ...result, stopped: problem };
  }
  return result;
}

/** Daily, from the live site: whether the ticket system answers and takes the key. Makes no
 * ticket, and runs before the hand-over is switched on. Never throws. */
export async function checkTicketConnection(): Promise<string> {
  const key = portalKey();
  if (!key) return "off";
  let outcome: string;
  try {
    const response = await call(key, { ping: true });
    outcome = response.ok ? (okAnswer.safeParse(await response.json()).success ? "ok" : "answer not understood") : String(response.status);
  } catch {
    outcome = "no answer";
  }
  console.info(`[feedback-tickets] connection: ${outcome}`);
  return outcome;
}

/** For `after()`: tries now, and leaves whatever goes wrong to the daily job. */
export async function handOverFeedbackQuietly(): Promise<void> {
  try {
    await handOverFeedback();
  } catch {
    console.error("[feedback-tickets] not handed over; the daily job tries again");
  }
}

function call(key: string, body: unknown): Promise<Response> {
  return fetch(TICKETS_URL, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    redirect: "error",
    // Covers reading the answer as well as waiting for it.
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

function ticketBody(row: Row) {
  const text = row.message.length > MAX_TEXT ? `${row.message.slice(0, MAX_TEXT - 1)}…` : row.message;
  return { ref: row.id, kind: row.kind, text, at: new Date(row.created_at).toISOString(), link: `${SITE_URL}/platform/feedback/${row.id}` };
}

/** 429 says how many seconds to wait. An hour when it doesn't, a day at most. */
async function pause(platform: ReturnType<typeof createAdminClient>, retryAfter: string | null): Promise<void> {
  const seconds = Number(retryAfter);
  const wait = retryAfter && Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 86_400) : 3_600;
  const { error } = await platform
    .from("feedback_settings")
    .update({ tickets_paused_until: new Date(Date.now() + wait * 1000).toISOString() })
    .eq("id", true);
  if (error) console.error("[feedback-tickets] pause not saved");
}

/** What the platform admins are emailed about, once per problem (platform-ops-alerts.ts). */
export async function feedbackTicketAlerts(now = new Date()): Promise<OpsAlert[]> {
  const weekAgo = new Date(now.getTime() - GIVE_UP_MS).toISOString();
  const { data, error } = await createAdminClient({ schema: "platform" })
    .from("user_feedback")
    .select("ticket_state, ticket_state_at, ticket_error")
    .in("ticket_state", ["waiting", "failed", "forget"])
    .limit(1000);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as { ticket_state: string; ticket_state_at: string; ticket_error: string | null }[];
  const recent = (at: string) => Date.parse(at) >= Date.parse(weekAgo);
  const failed = rows.filter((r) => r.ticket_state === "failed" && recent(r.ticket_state_at)).length;
  const unforgotten = rows.filter((r) => r.ticket_state === "forget" && !recent(r.ticket_state_at)).length;
  const alerts: OpsAlert[] = [];
  if (rows.some((r) => r.ticket_state !== "failed" && r.ticket_error === "401")) {
    alerts.push({ key: "feedback.tickets_key", severity: "warning", message: "WonderApps refuses the key that turns feedback into tickets.", details: {} });
  }
  if (failed > 0) {
    alerts.push({ key: "feedback.tickets_failed", severity: "warning", message: "Some feedback messages didn't become WonderApps tickets.", details: { count: failed } });
  }
  if (unforgotten > 0) {
    alerts.push({ key: "feedback.tickets_forget", severity: "warning", message: "WonderApps hasn't yet removed the messages of some deleted accounts.", details: { count: unforgotten } });
  }
  return alerts;
}
