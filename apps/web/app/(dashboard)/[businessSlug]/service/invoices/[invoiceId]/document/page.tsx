import Link from "@cofounderai/core/navigation/link";
import { notFound } from "next/navigation";
import { resolveBusinessIdBySlug } from "@cofounderai/core/businesses/resolve";
import { InvoiceDocument } from "@cofounderai/core/documents-ui/invoice-document";
import { InvoiceMissingDetails } from "@cofounderai/core/documents-ui/invoice-missing";
import { PrintButton } from "@cofounderai/core/documents-ui/print-button";
import { hasPermission } from "@cofounderai/core/rbac/require-permission";
import { IssueInvoiceButton } from "@cofounderai/module-fsm/components/invoices/issue-invoice-button";
import { getInvoiceDocumentView } from "@cofounderai/module-fsm/lib/invoices/queries";
import { issueInvoiceAction } from "../actions";

/** F-8: a Service invoice as its customer sees it, to check, issue and print. A draft has no
 * number or date yet, so it's issued here before it's printed. */
export default async function ServiceInvoiceDocumentPage({ params }: { params: Promise<{ businessSlug: string; invoiceId: string }> }) {
  const { businessSlug, invoiceId } = await params;
  const businessId = await resolveBusinessIdBySlug(businessSlug);
  if (!businessId) notFound();
  const [view, canEdit] = await Promise.all([getInvoiceDocumentView(businessId, invoiceId), hasPermission(businessId, "invoices.edit")]);
  if (!view) notFound();
  const editor = `/${businessSlug}/service/invoices/${invoiceId}`;

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <Link href={editor} className="text-sm text-muted-foreground underline underline-offset-2">
          Back to invoice
        </Link>
        {!view.isDraft ? (
          <PrintButton />
        ) : canEdit && view.lines.length > 0 ? (
          <IssueInvoiceButton issueAction={issueInvoiceAction.bind(null, businessId, invoiceId)} />
        ) : null}
      </div>
      <InvoiceMissingDetails
        missing={view.missing}
        links={{
          business: `/${businessSlug}/business`,
          gst_profile: `/${businessSlug}/finance/profile`,
          customer: `/${businessSlug}/service/customers`,
          lines: editor,
        }}
      />
      <InvoiceDocument view={view} />
    </div>
  );
}
