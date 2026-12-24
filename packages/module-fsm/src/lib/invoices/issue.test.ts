import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeSupabase, writtenRow, type RecordedCall } from "@cofounderai/core/test-support/fake-supabase";

const state = vi.hoisted(() => ({ calls: [] as unknown[], status: "draft", lines: [] as unknown[], client: null as unknown }));
const recompute = vi.hoisted(() => vi.fn());
const publish = vi.hoisted(() => vi.fn());

vi.mock("@cofounderai/core/db/server", () => ({ createClient: async () => state.client }));
vi.mock("../../db/server", () => ({ createClient: async () => state.client }));
vi.mock("@cofounderai/core/licensing/queries", () => ({ requireModule: vi.fn() }));
vi.mock("@cofounderai/core/events/mutations", () => ({ publish }));
vi.mock("../estimates/mutations", () => ({ recomputeAndPersistTotals: recompute }));
vi.mock("../estimates/queries", () => ({ listEstimateLines: async () => state.lines, getEstimateForOpportunity: vi.fn() }));

import { issueInvoice } from "./mutations";

/** F-8 / COMPLY-P0-04.6: a draft becomes an invoice, with or without an email. */
describe("issueInvoice", () => {
  beforeEach(() => {
    recompute.mockReset();
    publish.mockReset();
    state.calls = [];
    state.status = "draft";
    state.lines = [{ id: "l" }];
    state.client = createFakeSupabase({
      query: (call) => {
        state.calls.push(call);
        return { data: { status: state.status }, error: null };
      },
      rpc: () => ({ data: "INV/26-27/0001", error: null }),
    });
  });
  const written = () => (state.calls as RecordedCall[]).map((c) => (c.kind === "query" ? writtenRow(c) : undefined)).filter(Boolean);

  it("works out GST again, then numbers it and dates it the day it's issued", async () => {
    await issueInvoice("b", "i");
    expect(recompute).toHaveBeenCalledWith("b", "i");
    expect(written()).toEqual([{ status: "issued", number: "INV/26-27/0001", doc_date: new Date().toISOString().slice(0, 10) }]);
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it("changes nothing on an invoice already issued", async () => {
    state.status = "sent";
    await issueInvoice("b", "i");
    expect(written()).toEqual([]);
    expect(recompute).not.toHaveBeenCalled();
  });

  it("refuses an invoice with no charges", async () => {
    state.lines = [];
    await expect(issueInvoice("b", "i")).rejects.toThrow("at least one charge");
    expect(written()).toEqual([]);
  });
});
