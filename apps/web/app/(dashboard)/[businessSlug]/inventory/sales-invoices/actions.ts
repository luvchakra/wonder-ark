"use server";

import { businessPath } from "@/lib/business-path";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@cofounderai/core/rbac/require-permission";
import {
  generateSalesInvoice,
  createCreditNote,
} from "@cofounderai/module-inventory/lib/sales-invoices/mutations";
import {
  getInvoicePayments,
  recordInvoicePayment,
  voidSalesInvoicePayment,
} from "@cofounderai/module-inventory/lib/sales-invoices/payments";
import { listSalesInvoiceItems, listCreditNotes } from "@cofounderai/module-inventory/lib/sales-invoices/queries";
import type {
  CreditNote,
  InvoicePayments,
  RecordInvoicePaymentInput,
  SalesInvoiceItem,
} from "@cofounderai/module-inventory/lib/sales-invoices/types";

async function invoicesPath(businessId: string) {
  return `${await businessPath(businessId)}/inventory/sales-invoices`;
}

/** Returns the reason it was refused: a thrown message is hidden from the user in production. */
export async function generateSalesInvoiceAction(
  businessId: string,
  salesOrderId: string,
): Promise<{ error: string } | { invoiceId: string }> {
  let invoiceId: string;
  try {
    await requirePermission(businessId, "invoices.create");
    invoiceId = await generateSalesInvoice(salesOrderId);
  } catch (error) {
    return actionError(error, "Could not generate the invoice.");
  }
  revalidatePath(await invoicesPath(businessId));
  return { invoiceId };
}

type PaymentActionResult = { error: string } | { success: true };

function actionError(error: unknown, fallback: string): { error: string } {
  const message = (error as { message?: unknown } | null)?.message;
  return { error: typeof message === "string" && message ? message : fallback };
}

export async function recordInvoicePaymentAction(
  businessId: string,
  invoiceId: string,
  input: RecordInvoicePaymentInput,
): Promise<PaymentActionResult> {
  try {
    await requirePermission(businessId, "invoices.edit");
    await recordInvoicePayment(businessId, invoiceId, input);
  } catch (error) {
    return actionError(error, "Could not record the payment.");
  }
  revalidatePath(await invoicesPath(businessId));
  return { success: true };
}

export async function voidInvoicePaymentAction(
  businessId: string,
  invoiceId: string,
  paymentId: string,
  reason: string,
): Promise<PaymentActionResult> {
  try {
    await requirePermission(businessId, "payments.void");
    await voidSalesInvoicePayment(businessId, invoiceId, paymentId, reason);
  } catch (error) {
    return actionError(error, "Could not void the payment.");
  }
  revalidatePath(await invoicesPath(businessId));
  return { success: true };
}

export async function fetchInvoicePaymentsAction(businessId: string, invoiceId: string): Promise<InvoicePayments> {
  return getInvoicePayments(businessId, invoiceId);
}

export async function createCreditNoteAction(
  businessId: string,
  invoiceId: string,
  isFull: boolean,
  subtotal: number | null,
  reason: string | null,
): Promise<void> {
  await requirePermission(businessId, "invoices.cancel");
  await createCreditNote(businessId, invoiceId, { isFull, subtotal, reason });
  revalidatePath(await invoicesPath(businessId));
}

export async function fetchSalesInvoiceItemsAction(invoiceId: string): Promise<SalesInvoiceItem[]> {
  return listSalesInvoiceItems(invoiceId);
}

export async function fetchCreditNotesAction(invoiceId: string): Promise<CreditNote[]> {
  return listCreditNotes(invoiceId);
}
