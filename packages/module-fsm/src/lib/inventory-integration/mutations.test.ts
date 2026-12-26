import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeSupabase, usedOp, writtenRow, type FakeSupabase } from "@cofounderai/core/test-support/fake-supabase";

/** ARK-59, ARK-60: what a job does to stock, against a small stock room that refuses what the
 * real one refuses (scripts/test-business-dates-and-service-writes.mjs covers the real one). */
const s = vi.hoisted(() => ({
  client: null as unknown,
  job: {} as Record<string, unknown>,
  free: {} as Record<string, number>,
  held: {} as Record<string, number>,
  plan: [] as { itemId: string; itemName: string; itemSku: null; unit: string; quantity: number }[],
}));
const refuse = { ok: false as const, error: "Not enough" };
const done = { ok: true as const, data: { movementId: "m" } };

vi.mock("@cofounderai/core/db/server", () => ({ createClient: async () => s.client }));
vi.mock("@cofounderai/core/licensing/queries", () => ({ requireModule: vi.fn(), hasModule: async () => true }));
vi.mock("@cofounderai/core/rbac/require-permission", () => ({ requirePermission: vi.fn() }));
vi.mock("./queries", () => ({ listJobMaterialRequirement: async () => s.plan }));
vi.mock("@cofounderai/module-inventory/contract/index", () => ({
  listWarehouses: async () => ({ ok: true, data: [{ id: "w" }] }),
  getAvailability: async (_b: string, item: string) => ({ ok: true, data: [{ available: s.free[item] ?? 0 }] }),
  listReservations: async () => ({
    ok: true,
    data: Object.entries(s.held).filter(([, q]) => q > 0).map(([itemId, quantity]) => ({ itemId, warehouseId: "w", quantity })),
  }),
  reserveStock: async (_b: string, item: string, _w: string, q: number) => {
    if ((s.free[item] ?? 0) < q) return refuse;
    s.free[item]! -= q;
    s.held[item] = (s.held[item] ?? 0) + q;
    return done;
  },
  releaseStock: async (_b: string, item: string, _w: string, q: number) => {
    if ((s.held[item] ?? 0) < q) return refuse;
    s.held[item]! -= q;
    s.free[item] = (s.free[item] ?? 0) + q;
    return done;
  },
  consumeStock: async (_b: string, item: string, _w: string, q: number) => {
    const fromHeld = Math.min(s.held[item] ?? 0, q);
    if ((s.free[item] ?? 0) < q - fromHeld) return refuse;
    s.held[item] = (s.held[item] ?? 0) - fromHeld;
    s.free[item] = (s.free[item] ?? 0) - (q - fromHeld);
    return done;
  },
}));

import { consumeJobParts, recordJobPartsConsumption, releaseJobParts, reserveJobParts, retryJobPartsReservation } from "./mutations";

const part = (itemId: string, quantity: number) => ({ itemId, itemName: itemId, itemSku: null, unit: "pcs", quantity });
const used = () => (s.job.parts_consumption as { itemId: string; actual: number; notTaken?: boolean }[]).map((l) => [l.itemId, l.actual, l.notTaken ?? false]);

beforeEach(() => {
  s.job = { parts_reservation_status: null, parts_consumption: null };
  s.free = { pipe: 5, valve: 1 };
  s.held = {};
  s.plan = [part("pipe", 3), part("valve", 2)];
  const client: FakeSupabase = createFakeSupabase({
    query: (call) => {
      if (usedOp(call, "update")) {
        Object.assign(s.job, writtenRow(call));
        return { data: null, error: null };
      }
      return { data: { ...s.job }, error: null };
    },
  });
  s.client = client;
});

describe("a job's parts", () => {
  it("cancelling gives back what the job reserved, and nothing it didn't", async () => {
    await reserveJobParts("b", "j");
    expect(s.job.parts_reservation_status).toBe("partially_reserved");
    await releaseJobParts("b", "j");
    expect(s.free).toEqual({ pipe: 5, valve: 1 });
    expect(s.job.parts_reservation_status).toBeNull();
  });

  it("a retry reserves only what is still missing", async () => {
    await reserveJobParts("b", "j");
    s.free.valve = 4;
    await retryJobPartsReservation("b", "j");
    expect(s.held).toEqual({ pipe: 3, valve: 2 });
    expect(s.job.parts_reservation_status).toBe("reserved");
  });

  it("completing uses the reserved parts, and marks a part it couldn't take instead of calling it used", async () => {
    await reserveJobParts("b", "j");
    await consumeJobParts("b", "j");
    expect(used()).toEqual([["pipe", 3, false], ["valve", 0, true]]);
    expect(s.free).toEqual({ pipe: 2, valve: 1 });
  });

  it("completing after a usage report gives back what was left reserved", async () => {
    await reserveJobParts("b", "j");
    await recordJobPartsConsumption("b", "j", [{ itemId: "pipe", actual: 1, returned: 0, wasted: 0 }]);
    await consumeJobParts("b", "j");
    expect(s.held.pipe).toBe(0);
    expect(s.free.pipe).toBe(4);
  });

  it("a usage report that stock can't cover is refused for that part and says so", async () => {
    await expect(
      recordJobPartsConsumption("b", "j", [
        { itemId: "pipe", actual: 2, returned: 0, wasted: 0 },
        { itemId: "valve", actual: 9, returned: 0, wasted: 0 },
      ]),
    ).rejects.toThrow("Not enough stock to take valve");
    expect(used()).toEqual([["pipe", 2, false]]);
    // The same report again takes nothing more.
    await recordJobPartsConsumption("b", "j", [{ itemId: "pipe", actual: 2, returned: 0, wasted: 0 }]);
    expect(s.free.pipe).toBe(3);
  });
});
