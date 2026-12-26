import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeSupabase, usedOp, writtenRow, type FakeSupabase } from "@cofounderai/core/test-support/fake-supabase";

const { state, publish, getInvoice, getInvoiceForJob, listInvoiceLines, recompute } = vi.hoisted(() => ({
  state: { client: null as unknown },
  publish: vi.fn(), getInvoice: vi.fn(), getInvoiceForJob: vi.fn(), listInvoiceLines: vi.fn(), recompute: vi.fn(),
}));
vi.mock("@cofounderai/core/db/server", () => ({ createClient: async () => state.client }));
vi.mock("../../db/server", () => ({ createClient: async () => state.client }));
vi.mock("@cofounderai/core/licensing/queries", () => ({ requireModule: vi.fn(), hasModule: vi.fn() }));
vi.mock("@cofounderai/core/events/mutations", () => ({ publish }));
vi.mock("../estimates/mutations", () => ({ recomputeAndPersistTotals: recompute }));
vi.mock("../estimates/queries", () => ({ getEstimateForOpportunity: vi.fn() }));
vi.mock("./queries", () => ({ getInvoice, getInvoiceForJob, listInvoiceLines }));

import { getOrCreateInvoiceForJob, voidInvoiceViaCreditNote } from "./mutations";

let client: FakeSupabase;
let creditNotes: { id: string }[];
let voidFails: boolean;
let invoiceSourceRef: Record<string, unknown>;
beforeEach(() => {
  vi.clearAllMocks();
  creditNotes = [];
  voidFails = false;
  invoiceSourceRef = { job_id: "job" };
  client = createFakeSupabase({
    query: (call) => {
      if (call.table === "jobs") return { data: { party_id: "p", opportunity_id: null }, error: null };
      if (call.table === "documents" && usedOp(call, "insert")) {
        const row = writtenRow(call)!;
        if (row.doc_type === "credit_note") creditNotes.push({ id: row.id as string });
        return { data: { id: "new-invoice" }, error: null };
      }
      if (usedOp(call, "update")) return { data: null, error: voidFails ? new Error("dropped") : null };
      if (call.table === "documents" && call.ops.some((op) => op.method === "select" && op.args[0] === "source_ref")) return { data: { source_ref: invoiceSourceRef }, error: null };
      return { data: creditNotes[0] ?? null, error: null };
    },
    rpc: () => ({ data: "CN/26-27/0001", error: null }),
  });
  state.client = client;
  getInvoice.mockResolvedValue({ id: "inv", party_id: "p", status: "sent", subtotal: 1000, cgst_amount: 90, sgst_amount: 90, igst_amount: 0, total_amount: 1180 });
});
const updates = () => client.queries("documents").filter((q) => usedOp(q, "update")).map(writtenRow);

describe("ARK-29: voiding an issued invoice", () => {
  it("tells Finance about the credit note, not the invoice, then marks it voided", async () => {
    await voidInvoiceViaCreditNote("b", "inv", "Wrong price");
    expect(creditNotes).toHaveLength(1);
    expect(creditNotes[0]!.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(publish).toHaveBeenCalledWith({
      businessId: "b", type: "document.issued", requiredModule: "gst",
      payload: { documentId: creditNotes[0]!.id, docType: "credit_note" },
    });
    expect(updates()).toEqual([{ status: "voided" }]);
  });

  it.each([[{ cost_of_goods: 121.5 }, { invoice_id: "inv", cost_of_goods: 121.5 }], [{}, { invoice_id: "inv" }]])(
    "ARK-32: takes back the cost the invoice recorded (%j)",
    async (recorded, expected) => {
      Object.assign(invoiceSourceRef, recorded);
      await voidInvoiceViaCreditNote("b", "inv");
      const insert = client.queries("documents").find((q) => usedOp(q, "insert"))!;
      expect(writtenRow(insert)!.source_ref).toEqual(expected);
    },
  );

  it("reuses its credit note when a void that stopped part-way is tried again", async () => {
    voidFails = true;
    await expect(voidInvoiceViaCreditNote("b", "inv")).rejects.toThrow("dropped");
    voidFails = false;
    await voidInvoiceViaCreditNote("b", "inv");
    expect(creditNotes).toHaveLength(1);
    expect(client.rpcs("next_number")).toHaveLength(1);
  });

  it("stays unvoided if Finance can't be told", async () => {
    publish.mockRejectedValueOnce(new Error("offline"));
    await expect(voidInvoiceViaCreditNote("b", "inv")).rejects.toThrow("offline");
    expect(updates()).toEqual([]);
  });

  it("raises no credit note for a draft or an invoice already voided", async () => {
    getInvoice.mockResolvedValue({ id: "inv", status: "draft" });
    await expect(voidInvoiceViaCreditNote("b", "inv")).rejects.toThrow("hasn't been issued");
    getInvoice.mockResolvedValue({ id: "inv", status: "voided" });
    await voidInvoiceViaCreditNote("b", "inv");
    expect(creditNotes).toEqual([]);
    expect(publish).not.toHaveBeenCalled();
  });
});

describe("ARK-28: the job's invoice after a void", () => {
  it("is a new draft with the voided invoice's charges", async () => {
    getInvoiceForJob.mockResolvedValue({ id: "inv", status: "voided" });
    listInvoiceLines.mockResolvedValue([{ item_id: "i", quantity: 2, unit_price: 500, tax_rate: 18, taxable: true, hsn_code: null, job_charge_type_id: null, sort_order: 0 }]);
    const id = await getOrCreateInvoiceForJob("b", "job");
    expect(id).not.toBe("inv");
    // ARK-62: a second click works out the same id, so it can't start another draft.
    expect(await getOrCreateInvoiceForJob("b", "job")).toBe(id);
    expect(listInvoiceLines).toHaveBeenCalledWith("b", "inv");
    expect(recompute).toHaveBeenCalledWith("b", id);
  });
  it("is the same invoice while it stands", async () => {
    getInvoiceForJob.mockResolvedValue({ id: "inv", status: "sent" });
    expect(await getOrCreateInvoiceForJob("b", "job")).toBe("inv");
  });
});
