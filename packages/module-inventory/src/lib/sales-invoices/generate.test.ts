import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeSupabase, eqFilters, usedOp, writtenRow, type FakeSupabase } from "@cofounderai/core/test-support/fake-supabase";

const { state, publish } = vi.hoisted(() => ({ state: { client: null as unknown }, publish: vi.fn() }));
vi.mock("@cofounderai/core/db/server", () => ({ createClient: async () => state.client }));
vi.mock("../../db/server", () => ({ createClient: async () => state.client }));
vi.mock("@cofounderai/core/events/mutations", () => ({ publish }));
vi.mock("./payments", () => ({ refreshPaymentStatusAfterCredit: vi.fn() }));

import { generateSalesInvoice } from "./mutations";

let client: FakeSupabase;
function setup({ buyer = "Karnataka" as string | null, registration = "regular", canUpdate = true } = {}) {
  client = createFakeSupabase({
    query: (call) => {
      if (call.table === "documents") return { data: { business_id: "b", party_id: "p", discount_amount: "200", shipping_amount: 0 }, error: null };
      if (call.table === "business_settings") return { data: { state: "Karnataka", gst_registration_type: registration }, error: null };
      if (call.table === "tax_identities") return { data: { state: buyer }, error: null };
      if (call.table === "document_lines") {
        if (usedOp(call, "update")) return { data: canUpdate ? [{ id: "untaxed" }] : [], error: null };
        const line = { quantity: 2, unit_price: "500", tax_rate: "18", taxable: true, igst_amount: 0 };
        return { data: [{ ...line, id: "untaxed", cgst_amount: 0, sgst_amount: 0 }, { ...line, id: "taxed", cgst_amount: 90, sgst_amount: 90 }], error: null };
      }
      return { data: null, error: null };
    },
    rpc: () => ({ data: "invoice", error: null }),
  });
  state.client = client;
}
const lineUpdates = () => client.queries("document_lines").filter((q) => usedOp(q, "update"));

/** ARK-30 (SP-7): the invoice copies the order's tax, so the order must have it first. */
describe("generateSalesInvoice", () => {
  beforeEach(() => vi.clearAllMocks());

  it("refuses, and creates nothing, while a state is missing", async () => {
    setup({ buyer: null });
    await expect(generateSalesInvoice("so")).rejects.toThrow("the customer's state");
    expect(client.rpcs()).toEqual([]);
    expect(publish).not.toHaveBeenCalled();
  });

  it("adds the missing GST to the order's lines, after its share of the discount, leaving taxed lines alone", async () => {
    setup();
    expect(await generateSalesInvoice("so")).toBe("invoice");
    expect(lineUpdates().map((q) => [eqFilters(q).id, writtenRow(q)])).toEqual([["untaxed", { cgst_amount: 81, sgst_amount: 81, igst_amount: 0 }]]);
  });

  it("creates nothing when the member may not change the order", async () => {
    setup({ canUpdate: false });
    await expect(generateSalesInvoice("so")).rejects.toThrow("permission");
    expect(client.rpcs()).toEqual([]);
  });

  it("adds no GST for an unregistered business", async () => {
    setup({ registration: "unregistered", buyer: null });
    await generateSalesInvoice("so");
    expect(lineUpdates()).toEqual([]);
  });
});
