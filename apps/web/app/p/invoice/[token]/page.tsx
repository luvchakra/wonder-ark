import type { Metadata } from "next";
import { InvoiceDocument } from "@cofounderai/core/documents-ui/invoice-document";
import { PrintButton } from "@cofounderai/core/documents-ui/print-button";
import { getPublicSalesInvoice } from "@cofounderai/module-inventory/lib/sales-invoices/document";

export const metadata: Metadata = { title: "Invoice", robots: { index: false }, referrer: "no-referrer" };

/** SP-7: the Inventory invoice a customer opens from their email, without an account. */
export default async function PublicSalesInvoicePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const view = await getPublicSalesInvoice(token);
  if (!view) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-2 p-10 text-center">
        <h1 className="text-lg font-semibold">Link unavailable</h1>
        <p className="text-sm text-muted-foreground">This link is invalid or has expired. Ask the business for a new one.</p>
      </div>
    );
  }
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-4 sm:p-6">
      <div className="no-print flex justify-end">
        <PrintButton />
      </div>
      <InvoiceDocument view={view} />
    </main>
  );
}
