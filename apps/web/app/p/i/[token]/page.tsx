import type { Metadata } from "next";
import { getPublicInvoiceView } from "@cofounderai/module-fsm/lib/invoices/queries";
import { markInvoiceViewed } from "@cofounderai/module-fsm/lib/invoices/mutations";
import { PortalTokenError } from "@cofounderai/module-fsm/lib/portal-tokens/tokens";
import { InvoiceDocument } from "@cofounderai/core/documents-ui/invoice-document";
import { PrintButton } from "@cofounderai/core/documents-ui/print-button";

export const metadata: Metadata = { title: "Invoice", robots: { index: false }, referrer: "no-referrer" };

export default async function PublicInvoicePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;

  let view;
  try {
    view = await getPublicInvoiceView(token);
  } catch (err) {
    const message = err instanceof PortalTokenError ? err.message : "This link is invalid or has expired.";
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-2 p-10 text-center">
        <h1 className="text-lg font-semibold">Link unavailable</h1>
        <p className="text-sm text-muted-foreground">{message}</p>
      </div>
    );
  }

  // Best-effort "sent -> viewed" flip (same pattern as the public estimate page) --
  // never blocks rendering the invoice on a failed write.
  void markInvoiceViewed(token).catch(() => {});

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-4 sm:p-6">
      <div className="no-print flex justify-end">
        <PrintButton />
      </div>
      <InvoiceDocument view={view} />
    </main>
  );
}
