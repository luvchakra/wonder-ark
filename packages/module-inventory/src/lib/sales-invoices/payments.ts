import { allRows } from "@cofounderai/core/db/read-all";
import { requireModule } from "@cofounderai/core/licensing/queries";
import { allocatePayment, recordPayment, voidPayment } from "@cofounderai/core/payments/mutations";
import { listPaymentsForDocument } from "@cofounderai/core/payments/queries";
import { createClient } from "../../db/server";
import { invoiceBalance, type InvoicePayments, type RecordInvoicePaymentInput } from "./types";

/**
 * Payments received against an Inventory sales invoice (D-7, SEC-7).
 *
 * The money lives in `core.payments` + `core.payment_allocations`, as it does for Service,
 * so Finance's Receivables and ledger follow without anything Inventory-specific. The
 * invoice's `payment_status` is derived from them and never set by hand: a "Paid" label
 * with no payment behind it left the invoice owed in Finance.
 */
async function loadInvoice(businessId: string, invoiceId: string): Promise<{ customer_id: string; total_amount: number }> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("sales_invoices")
    .select("customer_id, total_amount")
    .eq("org_id", businessId)
    .eq("id", invoiceId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Invoice not found.");
  return data;
}

async function loadCreditedTotal(businessId: string, invoiceId: string): Promise<number> {
  const supabase = await createClient();
  const { data, error } = await allRows(() => supabase
    .from("credit_notes")
    .select("total_amount")
    .eq("org_id", businessId)
    .eq("sales_invoice_id", invoiceId));
  if (error) throw error;
  return (data ?? []).reduce((sum, note) => sum + Number(note.total_amount), 0);
}

export async function getInvoicePayments(businessId: string, invoiceId: string): Promise<InvoicePayments> {
  const [invoice, credited, payments] = await Promise.all([
    loadInvoice(businessId, invoiceId),
    loadCreditedTotal(businessId, invoiceId),
    listPaymentsForDocument(invoiceId),
  ]);
  const paid = payments.filter((p) => !p.voided_at).reduce((sum, p) => sum + p.allocated_amount, 0);
  return { ...invoiceBalance(Number(invoice.total_amount), paid, credited), payments };
}

export async function syncInvoicePaymentStatus(businessId: string, invoiceId: string): Promise<void> {
  const { status } = await getInvoicePayments(businessId, invoiceId);
  const supabase = await createClient();
  const { error } = await supabase
    .from("sales_invoices")
    .update({ payment_status: status })
    .eq("org_id", businessId)
    .eq("id", invoiceId);
  if (error) throw error;
}

/** After a credit note, which can settle what a part payment left owing. The credit note is
 * already issued by then, so a failure here is logged rather than thrown: it must not read
 * as "no credit note" and invite a second one. */
export async function refreshPaymentStatusAfterCredit(businessId: string, invoiceId: string): Promise<void> {
  try {
    await syncInvoicePaymentStatus(businessId, invoiceId);
  } catch (error) {
    console.error("Credit note issued, but the invoice's payment status wasn't refreshed", error);
  }
}

export async function recordInvoicePayment(
  businessId: string,
  invoiceId: string,
  input: RecordInvoicePaymentInput,
): Promise<void> {
  await requireModule(businessId, "inventory");
  const amount = Math.round(input.amount * 100) / 100;
  if (!(amount > 0)) throw new Error("Payment amount must be greater than zero.");
  // A day's slack: the business can already be on tomorrow's date in UTC terms.
  const latest = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.paymentDate) || input.paymentDate > latest) {
    throw new Error("Enter the date the payment was received. It can't be in the future.");
  }

  const [invoice, current] = await Promise.all([
    loadInvoice(businessId, invoiceId),
    getInvoicePayments(businessId, invoiceId),
  ]);

  // On a retry this payment is already in the total, so it isn't counted against itself.
  const alreadyRecorded = current.payments.find((p) => p.id === input.paymentId && !p.voided_at)?.allocated_amount ?? 0;
  const { outstanding } = invoiceBalance(
    Number(invoice.total_amount),
    current.paid - alreadyRecorded,
    current.credited,
  );
  if (amount > outstanding) {
    throw new Error(`Only ₹${outstanding.toFixed(2)} is still owed on this invoice.`);
  }

  const payment = await recordPayment({
    id: input.paymentId,
    businessId,
    partyId: invoice.customer_id,
    method: input.method,
    amount,
    paymentDate: input.paymentDate,
    reference: input.reference,
  });
  await allocatePayment({
    id: input.paymentId,
    businessId,
    paymentId: payment.id,
    documentId: invoiceId,
    amount,
  });
  await syncInvoicePaymentStatus(businessId, invoiceId);
}

/** SEC-7: a recorded payment is corrected by voiding it. Core decides who may
 * (`payments.void`, maker-checker) and has Finance reverse its entry; this only checks the
 * payment is on this invoice and refreshes the status. */
export async function voidSalesInvoicePayment(
  businessId: string,
  invoiceId: string,
  paymentId: string,
  reason: string,
): Promise<void> {
  await requireModule(businessId, "inventory");
  const { payments } = await getInvoicePayments(businessId, invoiceId);
  if (!payments.some((p) => p.id === paymentId && !p.voided_at)) {
    throw new Error("That payment isn't applied to this invoice.");
  }
  await voidPayment({ businessId, paymentId, reason });
  await syncInvoicePaymentStatus(businessId, invoiceId);
}
