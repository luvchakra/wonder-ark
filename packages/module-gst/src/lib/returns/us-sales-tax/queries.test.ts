import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeSupabase } from "@cofounderai/core/test-support/fake-supabase";

/** COMPLY-P1-02.7 / ARK-23: a US return counts the discount and shipping on each document. */
const db = vi.hoisted(() => ({ client: null as unknown, state: "TX", docs: [] as unknown[], lines: [] as unknown[] }));
vi.mock("@cofounderai/core/db/server", () => ({ createClient: async () => db.client }));
vi.mock("../../exemption-certificates/queries", () => ({ getValidExemptionCertificateForParty: async () => null }));
vi.mock("../../us-product-taxability/queries", () => ({
  getUsProductTaxability: async () => ({ resolved: true, treatment: "taxable", ratePercent: 10, category: "tangible_goods", ruleRefs: [] }),
}));

import { getUsSalesTaxReturn } from "./queries";

const doc = (over: Record<string, unknown> = {}) => ({ id: "i1", doc_type: "invoice", party_id: "p", source_ref: {}, discount_amount: 0, shipping_amount: 0, ...over });
const line = (unit_price: number, over: Record<string, unknown> = {}) => ({ document_id: "i1", item_id: "item", quantity: 1, unit_price, taxable: true, ...over });

beforeEach(() => {
  db.docs = [];
  db.lines = [];
  db.client = createFakeSupabase({
    query: (call) => {
      if (call.table === "documents") return { data: db.docs, error: null };
      if (call.table === "document_lines") {
        const wanted = call.ops.find((op) => op.method === "in")!.args[1] as string[];
        return { data: (db.lines as { document_id: string }[]).filter((l) => wanted.includes(l.document_id)), error: null };
      }
      return { data: [{ id: "a", party_id: "p", kind: "shipping", is_primary: true, state: db.state, country: "US" }], error: null };
    },
  });
});
const run = (state: string) => {
  db.state = state;
  return getUsSalesTaxReturn("b", state, "2026-05-01", "2026-05-31");
};

describe("getUsSalesTaxReturn", () => {
  it("taxes the value after the discount and with shipping", async () => {
    db.docs = [doc({ discount_amount: 100, shipping_amount: 20 })];
    db.lines = [line(300), line(200)];
    const r = await run("TX");
    expect(r.grossSales).toBeCloseTo(420);
    expect(r.taxableSales).toBeCloseTo(420);
    expect(r.taxCollected).toBeCloseTo(42);
  });

  it("leaves the share on an exempt line untaxed", async () => {
    db.docs = [doc({ discount_amount: 100 })];
    db.lines = [line(300), line(200, { taxable: false })];
    const r = await run("TX");
    expect(r.taxableSales).toBeCloseTo(240);
    expect(r.exemptSalesByReason.lineNotTaxable).toBeCloseTo(160);
  });

  it("reports California's delivery charge as exempt", async () => {
    db.docs = [doc({ discount_amount: 100, shipping_amount: 20 })];
    db.lines = [line(500)];
    const r = await run("CA");
    expect(r.grossSales).toBeCloseTo(420);
    expect(r.taxableSales).toBeCloseTo(400);
    expect(r.exemptSalesByReason.delivery).toBeCloseTo(20);
    expect(r.taxCollected).toBeCloseTo(40);
  });

  it.each(["TX", "CA"])("nets a voided Service invoice to nothing in %s, though its credit note has no lines", async (state) => {
    const amounts = { discount_amount: 100, shipping_amount: 20 };
    db.docs = [doc({ ...amounts, id: "i1" }), doc({ ...amounts, id: "c1", doc_type: "credit_note", source_ref: { invoice_id: "i1" } })];
    db.lines = [line(500)];
    const r = await run(state);
    expect(r.grossSales).toBeCloseTo(0);
    expect(r.taxCollected).toBeCloseTo(0);
  });
});
