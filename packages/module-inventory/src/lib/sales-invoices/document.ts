import { createClient as createCoreClient } from "@cofounderai/core/db/server";
import { createAdminClient as createCoreAdminClient } from "@cofounderai/core/db/admin";
import { writeAuditLog } from "@cofounderai/core/audit/mutations";
import { loadInvoiceView } from "@cofounderai/core/documents/invoice-loader";
import { createInvoiceLinkToken, INVOICE_LINK_DAYS, verifyInvoiceLinkToken } from "@cofounderai/core/documents/invoice-link";
import type { InvoiceView } from "@cofounderai/core/documents/invoice-view";
import { distinctSubject, onBehalfOf, platformSender, EMAIL_NOT_SET_UP, sendPlatformEmail } from "@cofounderai/core/email/platform-mailer";
import { renderEmailHtml, renderEmailText } from "@cofounderai/core/email/render";
import { requireModule } from "@cofounderai/core/licensing/queries";
import { requirePermission } from "@cofounderai/core/rbac/require-permission";
import { SITE_URL } from "@cofounderai/core/site";

/** SP-7: a sales invoice as its customer sees it, read with the member's own RLS-scoped client. */
export async function getSalesInvoiceDocument(
  businessId: string,
  invoiceId: string,
): Promise<{ view: InvoiceView; customerEmail: string | null } | null> {
  const core = await createCoreClient({ schema: "core" });
  const view = await loadInvoiceView(core, businessId, invoiceId, "inventory");
  if (!view) return null;
  return { view, customerEmail: await customerEmail(businessId, invoiceId) };
}

async function customerEmail(businessId: string, invoiceId: string): Promise<string | null> {
  const core = await createCoreClient({ schema: "core" });
  const { data: doc, error } = await core.from("documents").select("party_id").eq("id", invoiceId).eq("business_id", businessId).single();
  if (error) throw error;
  const { data: party, error: partyError } = await core.from("parties").select("email").eq("id", doc.party_id).eq("business_id", businessId).single();
  if (partyError) throw partyError;
  return party.email?.trim() || null;
}

/** The page behind an emailed link: no session, so the signed token alone names the invoice. */
export async function getPublicSalesInvoice(rawToken: string): Promise<InvoiceView | null> {
  const link = verifyInvoiceLinkToken(rawToken);
  if (!link) return null;
  return loadInvoiceView(createCoreAdminClient({ schema: "core" }), link.businessId, link.invoiceId, "inventory");
}

/**
 * Emails the customer a link to the invoice. The address is always the one on the customer's
 * own record, never one the browser sent. An unknown outcome is reported as such and never
 * retried here.
 */
export async function emailSalesInvoice(businessId: string, invoiceId: string): Promise<{ to: string }> {
  await requireModule(businessId, "inventory");
  await requirePermission(businessId, "invoices.edit");

  const found = await getSalesInvoiceDocument(businessId, invoiceId);
  if (!found) throw new Error("Invoice not found.");
  const { view, customerEmail: to } = found;
  if (!to) throw new Error("This customer has no email address. Add one under Customers first.");

  const sender = await platformSender();
  if (!sender) throw new Error(EMAIL_NOT_SET_UP);

  const url = `${SITE_URL}/p/invoice/${createInvoiceLinkToken(businessId, invoiceId)}`;
  const body = `Invoice **${view.number ?? ""}** from ${view.seller.name} is ready to view, print or save. The link works for ${INVOICE_LINK_DAYS} days.`;
  const action = { label: "View invoice", url };
  const result = await sendPlatformEmail({
    ...onBehalfOf(view.seller.name, view.seller.email),
    to,
    subject: distinctSubject(`Invoice ${view.number ?? ""} from ${view.seller.name}`),
    text: renderEmailText(body, null, action),
    html: renderEmailHtml({
      brandName: view.seller.name,
      heading: "Your invoice",
      body,
      action,
      websiteUrl: view.seller.website,
      replyToEmail: view.seller.email ?? sender.fromEmail,
    }),
  });
  if (result.status === "failed") throw new Error(`Could not send the invoice: ${result.reason}`);

  await writeAuditLog({
    businessId,
    action: "document.emailed",
    entityType: "document",
    entityId: invoiceId,
    after: { number: view.number, outcome: result.status },
  });
  if (result.status === "unknown") throw new Error(result.reason);
  return { to };
}
