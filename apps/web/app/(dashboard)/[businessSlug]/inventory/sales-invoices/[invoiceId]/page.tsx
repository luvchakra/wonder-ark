import Link from "@cofounderai/core/navigation/link";
import { notFound } from "next/navigation";
import { resolveBusinessIdBySlug } from "@cofounderai/core/businesses/resolve";
import { InvoiceDocument } from "@cofounderai/core/documents-ui/invoice-document";
import { InvoiceMissingDetails } from "@cofounderai/core/documents-ui/invoice-missing";
import { PrintButton } from "@cofounderai/core/documents-ui/print-button";
import { hasPermission } from "@cofounderai/core/rbac/require-permission";
import { EmailInvoiceButton } from "@cofounderai/module-inventory/components/sales-invoices/email-invoice-button";
import { getSalesInvoiceDocument } from "@cofounderai/module-inventory/lib/sales-invoices/document";
import { emailSalesInvoiceAction } from "./actions";

/** SP-7: one sales invoice as its customer sees it, to print, save as PDF or email. */
export default async function SalesInvoicePage({ params }: { params: Promise<{ businessSlug: string; invoiceId: string }> }) {
  const { businessSlug, invoiceId } = await params;
  const businessId = await resolveBusinessIdBySlug(businessSlug);
  if (!businessId) notFound();
  const [found, canEdit] = await Promise.all([getSalesInvoiceDocument(businessId, invoiceId), hasPermission(businessId, "invoices.edit")]);
  if (!found) notFound();

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <Link href={`/${businessSlug}/inventory/sales-invoices`} className="text-sm text-muted-foreground underline underline-offset-2">
          Sales invoices
        </Link>
        <div className="flex flex-wrap gap-2">
          <PrintButton variant={canEdit ? "outline" : "default"} />
          {canEdit ? (
            <EmailInvoiceButton
              customerEmail={found.customerEmail}
              emailAction={emailSalesInvoiceAction.bind(null, businessId, invoiceId)}
            />
          ) : null}
        </div>
      </div>
      <InvoiceMissingDetails
        missing={found.view.missing}
        links={{
          business: `/${businessSlug}/business`,
          gst_profile: `/${businessSlug}/finance/profile`,
          customer: `/${businessSlug}/inventory/customers`,
          lines: `/${businessSlug}/inventory/products`,
        }}
      />
      <InvoiceDocument view={found.view} />
    </div>
  );
}
