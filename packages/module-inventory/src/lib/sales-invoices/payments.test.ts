import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeSupabase, eqFilters, usedOp, writtenRow } from "@cofounderai/core/test-support/fake-supabase";

const { createClient, requireModule, recordPayment, allocatePayment, voidPayment, listPaymentsForDocument } = vi.hoisted(() => ({
  createClient: vi.fn(),
  requireModule: vi.fn(),
  recordPayment: vi.fn(),
  allocatePayment: vi.fn(),
  voidPayment: vi.fn(),
  listPaymentsForDocument: vi.fn(),
}));
vi.mock("../../db/server", () => ({ createClient }));
vi.mock("@cofounderai/core/licensing/queries", () => ({ requireModule }));
vi.mock("@cofounderai/core/payments/mutations", () => ({ recordPayment, allocatePayment, voidPayment }));
vi.mock("@cofounderai/core/payments/queries", () => ({ listPaymentsForDocument }));

const { getInvoicePayments, recordInvoicePayment, refreshPaymentStatusAfterCredit, voidSalesInvoicePayment } =
  await import("./payments");
const { invoiceBalance } = await import("./types");

const BUSINESS = "b0000000-0000-0000-0000-000000000001";
const INVOICE = "i0000000-0000-0000-0000-000000000001";
const PAYMENT = "a0000000-0000-0000-0000-000000000001";

type Row = { id: string; allocated_amount: number; voided_at: string | null };

/** An invoice for 1,180.50 and a tiny ledger that recording and voiding write to. */
function setup({ credited = 0, payments = [] as Row[], invoiceFound = true } = {}) {
  const ledger = [...payments];
  const supabase = createFakeSupabase({
    query: (call) => {
      if (usedOp(call, "update")) return { data: null, error: null };
      if (call.table === "credit_notes") return { data: credited ? [{ total_amount: String(credited) }] : [], error: null };
      return { data: invoiceFound ? { customer_id: "cust-1", total_amount: "1180.50" } : null, error: null };
    },
  });
  createClient.mockResolvedValue(supabase);
  listPaymentsForDocument.mockImplementation(async () => [...ledger]);
  recordPayment.mockImplementation(async (input: { id: string }) => ({ id: input.id }));
  allocatePayment.mockImplementation(async (input: { paymentId: string; amount: number }) => {
    if (!ledger.some((p) => p.id === input.paymentId)) {
      ledger.push({ id: input.paymentId, allocated_amount: input.amount, voided_at: null });
    }
  });
  voidPayment.mockImplementation(async ({ paymentId }: { paymentId: string }) => {
    ledger.find((p) => p.id === paymentId)!.voided_at = "2026-12-24T00:00:00Z";
  });
  const statusWrites = () => supabase.queries("sales_invoices").filter((q) => usedOp(q, "update"));
  return { supabase, statusWrites };
}

const pay = (amount: number, over: Record<string, unknown> = {}) =>
  recordInvoicePayment(BUSINESS, INVOICE, {
    paymentId: PAYMENT,
    method: "upi",
    amount,
    paymentDate: "2026-12-20",
    reference: "UTR1",
    ...over,
  });

beforeEach(() => vi.clearAllMocks());

describe("invoiceBalance", () => {
  it("nets payments and credit notes to the paisa", () => {
    expect(invoiceBalance(0.3, 0.1, 0.2)).toEqual({ paid: 0.1, credited: 0.2, outstanding: 0, status: "paid" });
    expect(invoiceBalance(100, 40, 0)).toMatchObject({ outstanding: 60, status: "partial" });
    expect(invoiceBalance(100, 0, 0)).toMatchObject({ outstanding: 100, status: "unpaid" });
  });

  it("doesn't call a fully credited invoice paid when no money arrived", () => {
    expect(invoiceBalance(100, 0, 100)).toMatchObject({ outstanding: 0, status: "unpaid" });
  });
});

describe("recordInvoicePayment", () => {
  it("records the money against the invoice and marks it paid", async () => {
    const { statusWrites } = setup();
    await pay(1180.5);

    expect(recordPayment).toHaveBeenCalledWith({
      id: PAYMENT, businessId: BUSINESS, partyId: "cust-1", method: "upi", amount: 1180.5, paymentDate: "2026-12-20", reference: "UTR1",
    });
    expect(allocatePayment).toHaveBeenCalledWith({
      id: PAYMENT, businessId: BUSINESS, paymentId: PAYMENT, documentId: INVOICE, amount: 1180.5,
    });
    expect(writtenRow(statusWrites()[0]!)).toEqual({ payment_status: "paid" });
    expect(eqFilters(statusWrites()[0]!)).toEqual({ org_id: BUSINESS, id: INVOICE });
  });

  it("marks a part payment as partial", async () => {
    const { statusWrites } = setup();
    await pay(500);
    expect(writtenRow(statusWrites()[0]!)).toEqual({ payment_status: "partial" });
  });

  it("refuses more than is owed after credit notes and earlier payments", async () => {
    setup({ credited: 180.5, payments: [{ id: "old", allocated_amount: 400, voided_at: null }] });
    await expect(pay(600.01)).rejects.toThrow("Only ₹600.00 is still owed");
    expect(recordPayment).not.toHaveBeenCalled();
  });

  it("accepts the same payment sent twice instead of calling it an overpayment", async () => {
    const { statusWrites } = setup();
    await pay(1180.5);
    await pay(1180.5);
    expect(recordPayment.mock.calls.map(([input]) => input.id)).toEqual([PAYMENT, PAYMENT]);
    expect(writtenRow(statusWrites().at(-1)!)).toEqual({ payment_status: "paid" });
  });

  it.each([0, -5, Number.NaN, 0.001])("refuses an amount of %s", async (amount) => {
    setup();
    await expect(pay(amount)).rejects.toThrow("greater than zero");
    expect(recordPayment).not.toHaveBeenCalled();
  });

  it.each(["2999-01-01", "", "yesterday"])("refuses a received date of %j", async (paymentDate) => {
    setup();
    await expect(pay(100, { paymentDate })).rejects.toThrow("date the payment was received");
    expect(recordPayment).not.toHaveBeenCalled();
  });

  it("records nothing without an Inventory licence", async () => {
    setup();
    requireModule.mockRejectedValueOnce(new Error("MODULE_NOT_LICENSED"));
    await expect(pay(100)).rejects.toThrow("MODULE_NOT_LICENSED");
    expect(requireModule).toHaveBeenCalledWith(BUSINESS, "inventory");
    expect(recordPayment).not.toHaveBeenCalled();
  });

  it("records nothing for an invoice that isn't this business's", async () => {
    const { supabase } = setup({ invoiceFound: false });
    await expect(pay(100)).rejects.toThrow("Invoice not found.");
    expect(eqFilters(supabase.queries("sales_invoices")[0]!)).toEqual({ org_id: BUSINESS, id: INVOICE });
    expect(recordPayment).not.toHaveBeenCalled();
  });
});

describe("voidSalesInvoicePayment (SEC-7)", () => {
  const paid = [{ id: PAYMENT, allocated_amount: 1180.5, voided_at: null }];

  it("voids the payment and puts the invoice back to unpaid", async () => {
    const { statusWrites } = setup({ payments: paid.map((p) => ({ ...p })) });
    await voidSalesInvoicePayment(BUSINESS, INVOICE, PAYMENT, "Cheque bounced");
    expect(voidPayment).toHaveBeenCalledWith({ businessId: BUSINESS, paymentId: PAYMENT, reason: "Cheque bounced" });
    expect(writtenRow(statusWrites()[0]!)).toEqual({ payment_status: "unpaid" });
    await expect(getInvoicePayments(BUSINESS, INVOICE)).resolves.toMatchObject({ outstanding: 1180.5 });
  });

  it("refuses a payment that isn't on this invoice, or is already voided", async () => {
    setup({ payments: [{ ...paid[0]!, voided_at: "2026-12-01T00:00:00Z" }] });
    await expect(voidSalesInvoicePayment(BUSINESS, INVOICE, PAYMENT, "Cheque bounced")).rejects.toThrow("isn't applied");
    await expect(voidSalesInvoicePayment(BUSINESS, INVOICE, "other", "Cheque bounced")).rejects.toThrow("isn't applied");
    expect(voidPayment).not.toHaveBeenCalled();
  });
});

describe("refreshPaymentStatusAfterCredit", () => {
  it("turns a part-paid invoice paid once a credit note covers the rest", async () => {
    const { statusWrites } = setup({ credited: 180.5, payments: [{ id: "old", allocated_amount: 1000, voided_at: null }] });
    await refreshPaymentStatusAfterCredit(BUSINESS, INVOICE);
    expect(writtenRow(statusWrites()[0]!)).toEqual({ payment_status: "paid" });
  });

  it("doesn't report the issued credit note as failed when only the refresh fails", async () => {
    setup({ invoiceFound: false });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(refreshPaymentStatusAfterCredit(BUSINESS, INVOICE)).resolves.toBeUndefined();
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});
