import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeSupabase, writtenRow, type RecordedCall } from "@cofounderai/core/test-support/fake-supabase";

const state = vi.hoisted(() => ({ calls: [] as unknown[], status: "draft", number: "INV/26-27/0001" as string | null, customerState: "Kerala" as string | null, inventory: false, itemsFail: false, lines: [] as unknown[], client: null as unknown }));
const recompute = vi.hoisted(() => vi.fn());
const publish = vi.hoisted(() => vi.fn());

vi.mock("@cofounderai/core/db/server", () => ({ createClient: async () => state.client }));
vi.mock("../../db/server", () => ({ createClient: async () => state.client }));
vi.mock("@cofounderai/core/licensing/queries", () => ({ requireModule: vi.fn(), hasModule: async () => state.inventory }));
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
    state.number = "INV/26-27/0001";
    state.customerState = "Kerala";
    state.inventory = false;
    state.itemsFail = false;
    state.lines = [{ id: "l", item_id: "part", quantity: 1, unit_price: 100, tax_rate: 18, taxable: true }];
    state.client = createFakeSupabase({
      query: (call) => {
        state.calls.push(call);
        if (call.table === "business_settings") return { data: { state: "Karnataka", gst_registration_type: "regular" }, error: null };
        if (call.table === "tax_identities") return { data: { state: state.customerState }, error: null };
        if (call.table === "addresses") return { data: null, error: null };
        if (call.table === "items") return state.itemsFail ? { data: null, error: new Error("offline") } : { data: [{ id: "part", cost_price: "40.50" }], error: null };
        return { data: { status: state.status, party_id: "p", source_ref: { job_id: "j" } }, error: null };
      },
      rpc: (call) => {
        state.calls.push(call);
        return { data: state.number, error: null };
      },
    });
  });
  const written = () => (state.calls as RecordedCall[]).map((c) => (c.kind === "query" ? writtenRow(c) : c.args)).filter(Boolean);

  it("works out GST again, then numbers it and dates it the day it's issued", async () => {
    await issueInvoice("b", "i");
    expect(recompute).toHaveBeenCalledWith("b", "i");
    // The number, the date and the status are set together by the database (ARK-62;
    // scripts/test-business-dates-and-service-writes.mjs covers that side).
    expect(written()).toEqual([{ p_business_id: "b", p_invoice_id: "i", p_cost_of_goods: null }]);
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it("ARK-62: tells Finance nothing when another click issued it first", async () => {
    state.number = null;
    await issueInvoice("b", "i");
    expect(publish).not.toHaveBeenCalled();
  });

  it("ARK-32: keeps what the stocked parts cost, for Finance, when the business uses Inventory", async () => {
    state.inventory = true;
    state.lines = [
      { item_id: "part", quantity: 3, unit_price: 100, tax_rate: 18, taxable: true },
      { item_id: "labour", quantity: 1, unit_price: 500, tax_rate: 18, taxable: true },
    ];
    await issueInvoice("b", "i");
    expect(written()[0]).toMatchObject({ p_cost_of_goods: 121.5 });
  });

  it("ARK-32: isn't issued, and uses no number, when the costs can't be read", async () => {
    state.inventory = true;
    state.itemsFail = true;
    await expect(issueInvoice("b", "i")).rejects.toThrow("offline");
    expect(written()).toEqual([]);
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

  it("ARK-30: refuses, and uses no number, while the customer's state is missing", async () => {
    state.customerState = null;
    await expect(issueInvoice("b", "i")).rejects.toThrow("the customer's state");
    expect(written()).toEqual([]);
    expect(publish).not.toHaveBeenCalled();
  });
});
