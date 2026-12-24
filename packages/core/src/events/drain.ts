import { createAdminClient } from "../db/admin";
import { getEventHandlers } from "./registry";
import type { DomainEvent } from "./types";

function coreAdmin() {
  return createAdminClient({ schema: "core" });
}

/** How long a claimed event is held before another drain may take it, if this one dies. */
const CLAIM_MINUTES = 10;
const BATCH = 20;

export type DrainResult = { processed: number; parked: number; failed: number };

/**
 * Drains due domain events (status='pending', next_attempt_at <= now()), oldest first, until
 * none are left or `budgetMs` has passed -- runs with the admin client since a cron
 * invocation has no signed-in user. For each event: an unlicensed `required_module` parks it
 * (no attempts penalty); no registered handler for the event's type fails it permanently
 * (nothing will fix that by retrying); a handler that throws gets a retry with exponential
 * backoff, up to `max_attempts`, via core.record_domain_event_attempt() (D-9) -- this
 * function only decides the outcome, the SQL function is what atomically records it.
 *
 * EVENTS-01: called by the daily cron for every business, and right after an action for the
 * one business it touched (./drain-soon.ts), so two drains can overlap. Each event is
 * therefore claimed first; only the drain that got the claim runs its handlers.
 */
export async function drainDomainEvents({ businessId, budgetMs = 200_000 }: { businessId?: string; budgetMs?: number } = {}): Promise<DrainResult> {
  const supabase = coreAdmin();
  const deadline = Date.now() + budgetMs;
  const total: DrainResult = { processed: 0, parked: 0, failed: 0 };

  while (Date.now() < deadline) {
    let query = supabase
      .from("domain_events")
      .select("*")
      .eq("status", "pending")
      .lte("next_attempt_at", new Date().toISOString());
    if (businessId) query = query.eq("business_id", businessId);
    const { data, error } = await query.order("published_at").limit(BATCH);
    if (error) throw error;
    const events = (data ?? []) as DomainEvent[];

    for (const event of events) {
      if (Date.now() >= deadline) return total;
      if (!(await claim(supabase, event))) continue;
      total[await processEvent(supabase, event)]++;
    }
    if (events.length < BATCH) break;
  }
  return total;
}

/**
 * Takes the event by moving its due time forward, only if it is still the one that was read.
 * Two drains can't both match, and if this process dies the event falls due again by itself.
 */
async function claim(supabase: ReturnType<typeof coreAdmin>, event: DomainEvent): Promise<boolean> {
  const { data, error } = await supabase
    .from("domain_events")
    .update({ next_attempt_at: new Date(Date.now() + CLAIM_MINUTES * 60_000).toISOString() })
    .eq("id", event.id)
    .eq("status", "pending")
    .eq("next_attempt_at", event.next_attempt_at)
    .select("id");
  if (error) throw error;
  return (data ?? []).length > 0;
}

async function processEvent(supabase: ReturnType<typeof coreAdmin>, event: DomainEvent): Promise<keyof DrainResult> {
  if (event.required_module) {
    const { data: licensed, error: licenseError } = await supabase.rpc("has_module", {
      p_business_id: event.business_id,
      p_key: event.required_module,
    });
    if (licenseError) throw licenseError;
    if (!licensed) {
      await recordAttempt(supabase, event.id, "parked");
      return "parked";
    }
  }

  const eventHandlers = getEventHandlers(event.type);
  if (eventHandlers.length === 0) {
    await recordAttempt(supabase, event.id, "failed_permanent", `No handler registered for event type "${event.type}".`);
    return "failed";
  }

  // Every registered handler for this type runs, even if an earlier one throws --
  // one subscriber's failure (e.g. a transient error in module-crm's consumer)
  // must never stop module-fsm's own independent subscriber to the same event from
  // running. Each handler is expected to be idempotent (see module-fsm's own
  // prospect.won handler for why), so re-running all of them together on a retry is
  // safe even though only some actually failed last time.
  const errors: string[] = [];
  for (const handler of eventHandlers) {
    try {
      await handler(event);
    } catch (err) {
      errors.push(errorMessage(err));
    }
  }

  if (errors.length === 0) {
    await recordAttempt(supabase, event.id, "processed");
    return "processed";
  }
  await recordAttempt(supabase, event.id, "failed_retry", errors.join(" | "));
  return "failed";
}

/** Database errors arrive as plain objects with a message, not as `Error`s; without this the
 * recorded reason was "[object Object]". */
function errorMessage(err: unknown): string {
  const message = (err as { message?: unknown } | null)?.message;
  return typeof message === "string" && message ? message : String(err);
}

async function recordAttempt(
  supabase: ReturnType<typeof coreAdmin>,
  eventId: string,
  outcome: "processed" | "parked" | "failed_retry" | "failed_permanent",
  error?: string,
): Promise<void> {
  const { error: rpcError } = await supabase.rpc("record_domain_event_attempt", {
    p_event_id: eventId,
    p_outcome: outcome,
    p_error: error ?? null,
  });
  if (rpcError) throw rpcError;
}

/** Un-parks every event a business had waiting on `moduleKey` -- called from
 * activateLicense() (C-4) once the license actually activates, so a park caused by
 * "not licensed yet" doesn't wait for the next scheduled drain to notice the license
 * changed; the very next drain run picks these back up immediately either way. */
export async function replayParkedEvents(businessId: string, moduleKey: string): Promise<number> {
  const supabase = coreAdmin();
  const { data, error } = await supabase.rpc("replay_parked_events", {
    p_business_id: businessId,
    p_module: moduleKey,
  });
  if (error) throw error;
  return data as number;
}
