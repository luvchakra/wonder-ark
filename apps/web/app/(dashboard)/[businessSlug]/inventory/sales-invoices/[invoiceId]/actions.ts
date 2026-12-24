"use server";

import { emailSalesInvoice } from "@cofounderai/module-inventory/lib/sales-invoices/document";

export async function emailSalesInvoiceAction(businessId: string, invoiceId: string): Promise<{ to: string } | { error: string }> {
  try {
    return await emailSalesInvoice(businessId, invoiceId);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not send the invoice." };
  }
}
