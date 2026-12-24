import { describe, expect, it } from "vitest";
import { createFakeSupabase, type RecordedQuery } from "../test-support/fake-supabase";
import { loadInvoiceView } from "./invoice-loader";

const B = "business-1";

function client(document: unknown) {
  const calls: RecordedQuery[] = [];
  const fake = createFakeSupabase({
    query: (call) => {
      calls.push(call);
      const single = call.ops.some((o) => o.method === "maybeSingle" || o.method === "single");
      if (call.table === "documents" && single) return { data: document, error: null };
      if (call.table === "documents") return { data: [{ total_amount: "18" }], error: null };
      if (call.table === "businesses") return { data: { name: "Seller", address: "Pune" }, error: null };
      if (call.table === "parties") return { data: { name: "Buyer" }, error: null };
      if (call.table === "document_balances") return { data: { paid_amount: "100" }, error: null };
      if (call.table === "document_lines") {
        return { data: [{ id: "l", item_id: "i", quantity: "1", unit_price: "118", tax_rate: "0", taxable: true, hsn_code: null }], error: null };
      }
      if (call.table === "items") return { data: [{ id: "i", name: "Pump", unit: "pcs", hsn_code: "8413" }], error: null };
      return { data: single ? null : [], error: null };
    },
  });
  return { fake, calls };
}

describe("loadInvoiceView", () => {
  it("limits every read to the one business, since the public page reads past RLS", async () => {
    const { fake, calls } = client({ id: "d", party_id: "p", status: "issued", number: "INV/1", doc_date: "2026-12-24", total_amount: "118" });
    const view = await loadInvoiceView(fake, B, "d", "inventory");
    expect(view).toMatchObject({ balanceAmount: 0, isPaid: true, lines: [{ name: "Pump", hsnCode: "8413", unit: "pcs" }] });
    expect(calls.length).toBeGreaterThan(7);
    for (const call of calls) {
      const column = call.table === "businesses" ? "id" : "business_id";
      expect(call.ops, call.table).toContainEqual({ method: "eq", args: [column, B] });
    }
  });

  it("returns null when the business has no such invoice", async () => {
    const { fake, calls } = client(null);
    expect(await loadInvoiceView(fake, B, "d", "fsm")).toBeNull();
    expect(calls).toHaveLength(1);
  });
});
