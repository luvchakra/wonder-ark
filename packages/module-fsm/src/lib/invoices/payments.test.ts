import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeSupabase, eqFilters, usedOp, writtenRow } from "@cofounderai/core/test-support/fake-supabase";

const { createClient, requireModule, recordPayment, allocatePayment, getDocumentBalance, getInvoice } = vi.hoisted(() => ({
  createClient: vi.fn(),
  requireModule: vi.fn(),
  recordPayment: vi.fn(),
  allocatePayment: vi.fn(),
  getDocumentBalance: vi.fn(),
  getInvoice: vi.fn(),
}));
vi.mock("@cofounderai/core/db/server", () => ({ createClient }));
vi.mock("@cofounderai/core/licensing/queries", () => ({ requireModule }));
vi.mock("@cofounderai/core/payments/mutations", () => ({ recordPayment, allocatePayment, voidPayment: vi.fn() }));
vi.mock("@cofounderai/core/payments/queries", () => ({ getDocumentBalance }));
vi.mock("./queries", () => ({ getInvoice, getInvoiceForJob: vi.fn(), listInvoiceLines: vi.fn() }));

const mutations = await import("./mutations");
const BUSINESS = "b0000000-0000-0000-0000-000000000001";

function setup(balance: { paid_amount: number; balance_amount: number }) {
  const supabase = createFakeSupabase({
    query: (call) => ({ data: usedOp(call, "update") ? null : { status: "sent" }, error: null }),
  });
  createClient.mockResolvedValue(supabase);
  getInvoice.mockResolvedValue({ id: "inv-1", party_id: "cust-1" });
  recordPayment.mockResolvedValue({ id: "pay-1" });
  // Owed in full when the payment is checked, then what is left once it is applied.
  getDocumentBalance.mockResolvedValueOnce({ paid_amount: 0, balance_amount: 1180 }).mockResolvedValue(balance);
  return () => supabase.queries("documents").filter((q) => usedOp(q, "update"));
}

beforeEach(() => {
  vi.clearAllMocks();
  getDocumentBalance.mockReset();
});

// D-7: "Paid" is a consequence of money recorded, so Finance and the invoice can't disagree.
describe("a Service invoice becomes paid only through a payment", () => {
  it.each([
    ["paid", { paid_amount: 1180, balance_amount: 0 }],
    ["partially_paid", { paid_amount: 500, balance_amount: 680 }],
  ])("is %s from its balance after the payment is applied", async (status, balance) => {
    const updates = setup(balance);
    await mutations.recordManualPayment(BUSINESS, "inv-1", "upi", balance.paid_amount);
    expect(allocatePayment).toHaveBeenCalledWith({
      businessId: BUSINESS, paymentId: "pay-1", documentId: "inv-1", amount: balance.paid_amount,
    });
    expect(writtenRow(updates()[0]!)).toEqual({ status });
    expect(eqFilters(updates()[0]!)).toEqual({ id: "inv-1", business_id: BUSINESS });
  });

  it("stays as it was when the payment can't be applied", async () => {
    const updates = setup({ paid_amount: 0, balance_amount: 1180 });
    allocatePayment.mockRejectedValueOnce(new Error("denied"));
    await expect(mutations.recordManualPayment(BUSINESS, "inv-1", "upi", 1180)).rejects.toThrow("denied");
    expect(updates()).toHaveLength(0);
  });

  it.each(["draft", "voided"])("takes no payment on a %s invoice", async (status) => {
    setup({ paid_amount: 0, balance_amount: 1180 });
    getInvoice.mockResolvedValue({ id: "inv-1", party_id: "cust-1", status });
    await expect(mutations.recordManualPayment(BUSINESS, "inv-1", "upi", 1180)).rejects.toThrow();
    expect(recordPayment).not.toHaveBeenCalled();
  });

  it.each([
    [500, 500.01, "Only ₹500.00 is still owed"],
    [0, 10, "Nothing is owed"],
  ])("refuses more than the ₹%s still owed", async (owed, amount, message) => {
    setup({ paid_amount: 0, balance_amount: 0 });
    getDocumentBalance.mockReset().mockResolvedValue({ paid_amount: 1180 - owed, balance_amount: owed });
    await expect(mutations.recordManualPayment(BUSINESS, "inv-1", "upi", amount)).rejects.toThrow(message);
    expect(recordPayment).not.toHaveBeenCalled();
  });

  it("ARK-63: a retry of the same payment is recorded once, and isn't refused as too much", async () => {
    const supabase = createFakeSupabase({
      query: (call) => ({ data: call.table === "payment_allocations" ? { amount: 1180 } : { status: "sent" }, error: null }),
    });
    setup({ paid_amount: 1180, balance_amount: 0 });
    createClient.mockResolvedValue(supabase);
    getDocumentBalance.mockReset().mockResolvedValue({ paid_amount: 1180, balance_amount: 0 });
    await mutations.recordManualPayment(BUSINESS, "inv-1", "upi", 1180, undefined, undefined, "pay-id");
    expect(recordPayment).toHaveBeenCalledWith(expect.objectContaining({ id: "pay-id", amount: 1180 }));
    expect(allocatePayment).toHaveBeenCalledWith(expect.objectContaining({ id: "pay-id", documentId: "inv-1" }));
  });

  it("has no way to set paid or unpaid by hand", () => {
    expect(Object.keys(mutations).filter((name) => /^markInvoice(Paid|Unpaid)$/.test(name))).toEqual([]);
  });
});
