/** EVENTS-01: overlapping drains never run an event twice, and one run clears more than a batch. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DomainEvent } from "./types";
import { eqFilters, createFakeSupabase, usedOp, writtenRow, type QueryResult, type RecordedQuery } from "../test-support/fake-supabase";

const { createAdminClient } = vi.hoisted(() => ({ createAdminClient: vi.fn() }));
vi.mock("../db/admin", () => ({ createAdminClient }));

const { drainDomainEvents } = await import("./drain");
const { registerEventHandler } = await import("./registry");

const DUE = "2026-12-24T06:00:00.000001+00:00";
const event = (id: string, over: Partial<DomainEvent> = {}): DomainEvent => ({
  id, business_id: "b1", type: "test.ok", required_module: null, payload: {}, status: "pending", attempts: 0,
  max_attempts: 5, next_attempt_at: DUE, last_error: null, published_at: DUE, processed_at: null, ...over,
});

const ok = vi.fn(async () => undefined);
registerEventHandler("test.ok", ok);
registerEventHandler("test.throws", async () => { throw new Error("boom"); });

/** A queue that behaves like the table: claimed rows are no longer due. */
function queueOf(events: DomainEvent[], { taken = [] as string[], licensed = true } = {}) {
  let due = [...events];
  const supabase = createFakeSupabase({
    query: (call: RecordedQuery): QueryResult => {
      if (!usedOp(call, "update")) return { data: due.slice(0, 20), error: null };
      const id = eqFilters(call).id as string;
      due = due.filter((e) => e.id !== id);
      return { data: taken.includes(id) ? [] : [{ id }], error: null };
    },
    rpc: (call) => ({ data: call.fn === "has_module" ? licensed : null, error: null }),
  });
  createAdminClient.mockReturnValue(supabase);
  return supabase;
}
const outcomes = (s: ReturnType<typeof queueOf>) => s.rpcs("record_domain_event_attempt").map((r) => r.args.p_outcome);

beforeEach(() => vi.clearAllMocks());

describe("drainDomainEvents (EVENTS-01)", () => {
  it("keeps going past one batch until nothing is due", async () => {
    queueOf(Array.from({ length: 45 }, (_, i) => event(`e${i}`)));
    await expect(drainDomainEvents()).resolves.toEqual({ processed: 45, parked: 0, failed: 0 });
    expect(ok).toHaveBeenCalledTimes(45);
  });

  it("skips an event another drain claimed first", async () => {
    const supabase = queueOf([event("mine"), event("theirs")], { taken: ["theirs"] });
    await expect(drainDomainEvents()).resolves.toMatchObject({ processed: 1 });
    expect(ok).toHaveBeenCalledTimes(1);
    expect(outcomes(supabase)).toEqual(["processed"]);
  });

  it("claims only the event as it was read, and lets it fall due again if this run dies", async () => {
    const supabase = queueOf([event("e1")]);
    await drainDomainEvents();
    const claim = supabase.queries("domain_events").find((c) => usedOp(c, "update"))!;
    expect(eqFilters(claim)).toEqual({ id: "e1", status: "pending", next_attempt_at: DUE });
    expect(Date.parse((writtenRow(claim) as { next_attempt_at: string }).next_attempt_at)).toBeGreaterThan(Date.now());
  });

  it("limits itself to one business when asked", async () => {
    const supabase = queueOf([event("e1")]);
    await drainDomainEvents({ businessId: "b1" });
    expect(eqFilters(supabase.queries("domain_events")[0]!)).toMatchObject({ business_id: "b1" });
  });

  it("stops at its time budget and leaves the rest queued", async () => {
    queueOf([event("e1")]);
    await expect(drainDomainEvents({ budgetMs: 0 })).resolves.toEqual({ processed: 0, parked: 0, failed: 0 });
    expect(ok).not.toHaveBeenCalled();
  });

  it("parks without a licence, retries a failure and gives up on an unknown type", async () => {
    let supabase = queueOf([event("e1", { required_module: "gst" })], { licensed: false });
    await expect(drainDomainEvents()).resolves.toMatchObject({ parked: 1 });
    expect(outcomes(supabase)).toEqual(["parked"]);
    supabase = queueOf([event("e2", { type: "test.throws" }), event("e3", { type: "test.unknown" })]);
    await expect(drainDomainEvents()).resolves.toMatchObject({ failed: 2 });
    expect(outcomes(supabase)).toEqual(["failed_retry", "failed_permanent"]);
  });
});
