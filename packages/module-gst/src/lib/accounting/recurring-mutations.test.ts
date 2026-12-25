import { beforeEach, describe, expect, it, vi } from "vitest";

/** ARK-37: a due recurring entry posts only while the business's Finance licence is active. */
const state = vi.hoisted(() => ({ licence: { data: true as boolean | null, error: null as { message: string } | null }, marks: [] as unknown[] }));
const insertEntry = vi.hoisted(() => vi.fn(async () => "entry-1"));

const template = {
  id: "r1", business_id: "b1", name: "Rent", memo: null, frequency: "monthly", anchor_date: "2026-12-01", end_on: null, last_run_on: null, is_active: true,
  template_lines: [{ accountId: "a", debit: 100, credit: 0 }, { accountId: "b", debit: 0, credit: 100 }],
};

vi.mock("../../db/server", () => ({ createClient: vi.fn() }));
vi.mock("./journal-mutations", () => ({ insertEntry }));
vi.mock("../../db/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const row = table === "recurring_entries" ? template : null;
      const query = {
        select: () => query, eq: () => query, lte: () => query, gte: () => query,
        update: (values: unknown) => (state.marks.push(values), query),
        maybeSingle: async () => ({ data: row, error: null }),
        then: (resolve: (result: unknown) => unknown) => resolve({ data: row ? [row] : [], error: null }),
      };
      return query;
    },
  }),
}));
vi.mock("@cofounderai/core/db/admin", () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args: unknown) => {
      if (fn !== "has_module_write") return { data: "JE-1", error: null };
      expect(args).toEqual({ p_business_id: "b1", p_key: "gst" });
      return state.licence;
    },
  }),
}));

import { runDueRecurringEntries } from "./recurring-mutations";

beforeEach(() => {
  state.licence = { data: true, error: null };
  state.marks = [];
  insertEntry.mockClear();
});

describe("runDueRecurringEntries", () => {
  it("posts what is due while the licence is active", async () => {
    expect(await runDueRecurringEntries("2026-12-25")).toEqual({ businesses: 1, posted: 1, failed: 0 });
    expect(state.marks).toEqual([{ last_run_on: "2026-12-01" }]);
  });

  it("posts nothing without an active licence, and keeps it due", async () => {
    state.licence = { data: false, error: null };
    expect(await runDueRecurringEntries("2026-12-25")).toEqual({ businesses: 1, posted: 0, failed: 0 });
    expect(insertEntry).not.toHaveBeenCalled();
    expect(state.marks).toEqual([]);
  });

  it("posts nothing when the licence can't be read", async () => {
    state.licence = { data: null, error: { message: "unavailable" } };
    expect(await runDueRecurringEntries("2026-12-25")).toEqual({ businesses: 1, posted: 0, failed: 1 });
    expect(insertEntry).not.toHaveBeenCalled();
  });
});
