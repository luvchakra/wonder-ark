import { isDuplicate, stableId } from "../shared/stable-id";
import { allRowsIn } from "@cofounderai/core/db/read-all";
import { EMAIL_NOT_SET_UP, distinctSubject, onBehalfOf, platformSender, sendPlatformEmail } from "@cofounderai/core/email/platform-mailer";
import { createClient as createCoreClient } from "@cofounderai/core/db/server";
import { createAdminClient as createCoreAdminClient } from "@cofounderai/core/db/admin";
import { renderEmailHtml, renderEmailText } from "@cofounderai/core/email/render";
import { SITE_URL } from "@cofounderai/core/site";
import { loadGstStates, missingGstStateReason } from "@cofounderai/core/documents/gst-states";
import { publish } from "@cofounderai/core/events/mutations";
import { hasModule, requireModule } from "@cofounderai/core/licensing/queries";
import { recordPayment, allocatePayment, voidPayment } from "@cofounderai/core/payments/mutations";
import { getDocumentBalance } from "@cofounderai/core/payments/queries";
import type { PaymentMethod } from "@cofounderai/core/payments/types";
import { createClient as createFsmClient } from "../../db/server";
import { generatePortalToken, hashPortalToken, resolvePortalToken } from "../portal-tokens/tokens";
import { getEstimateForOpportunity } from "../estimates/queries";
import { recomputeAndPersistTotals } from "../estimates/mutations";
import { getInvoice, getInvoiceForJob, listInvoiceLines } from "./queries";
import type { Invoice } from "./types";

// Reused as-is for invoice charge lines -- both functions are already generic over any
// `core.documents` id, nothing about them is actually estimate-specific (F-3's own
// naming just reflects where they were first written).
export { addChargeLine, updateChargeLine, deleteChargeLine, reorderChargeLines } from "../estimates/mutations";

function coreClient() {
  return createCoreClient({ schema: "core" });
}

/** "Generate on completion or on demand" (PRD §2 Invoicing row) -- idempotent, one
 * invoice document per job (PRD §1.4's own model: the invoice is generated once, then
 * edited in place). If the job came from an approved estimate, its charge lines are
 * copied in as a starting point (still fully editable after -- "Editable document
 * view, charge adjustments" per PRD §1.4); a job with no opportunity (created directly,
 * F-5) or an estimate that was never approved starts with an empty invoice, and staff
 * add charges directly here -- this invoice editor is the only charge-line UI such a
 * job ever gets, closing the gap F-7 deliberately left open ("Charges are deliberately
 * not repeated here" -- true for opportunity-sourced jobs, not for job-only ones).
 * ARK-28: an issued invoice is corrected by voiding it, so a job whose invoice was voided
 * gets a new draft, starting from the voided invoice's own charges. */
export async function getOrCreateInvoiceForJob(businessId: string, jobId: string): Promise<string> {
  await requireModule(businessId, "fsm");
  const existing = await getInvoiceForJob(businessId, jobId);
  if (existing && existing.status !== "voided") return existing.id;

  const fsm = await createFsmClient();
  const { data: job, error: jobError } = await fsm.from("jobs").select("party_id, opportunity_id").eq("id", jobId).eq("business_id", businessId).single();
  if (jobError) throw jobError;

  const core = await coreClient();
  // ARK-62: two clicks get the same id, so the second finds the first one's draft instead of
  // starting another. A new draft after a void is keyed on the voided invoice.
  const invoiceId = stableId(`fsm-job-invoice:${jobId}:${existing?.id ?? "first"}`);
  const { error: docError } = await core
    .from("documents")
    .insert({ id: invoiceId, business_id: businessId, doc_type: "invoice", source_module: "fsm", source_ref: { job_id: jobId }, party_id: job.party_id, status: "draft" });
  if (docError && isDuplicate(docError)) return invoiceId;
  if (docError) throw docError;

  let copyFrom: string | null = existing?.id ?? null;
  if (!copyFrom && job.opportunity_id) {
    const estimate = await getEstimateForOpportunity(businessId, job.opportunity_id);
    if (estimate?.status === "approved") copyFrom = estimate.id;
  }
  const lines = copyFrom ? await listInvoiceLines(businessId, copyFrom) : [];
  if (lines.length > 0) {
    const { error: linesError } = await core.from("document_lines").insert(
      lines.map((l) => ({
        business_id: businessId,
        document_id: invoiceId,
        item_id: l.item_id,
        quantity: l.quantity,
        unit_price: l.unit_price,
        tax_rate: l.tax_rate,
        taxable: l.taxable,
        hsn_code: l.hsn_code,
        job_charge_type_id: l.job_charge_type_id,
        sort_order: l.sort_order,
      })),
    );
    if (linesError) throw linesError;
    // Recomputes each copied line's own CGST/SGST/IGST split fresh (never trusting
    // already-computed amounts for a second financial document) -- core.documents' own
    // trigger then sums those into the header automatically.
    await recomputeAndPersistTotals(businessId, invoiceId);
  }

  return invoiceId;
}

/** ARK-32: what the parts on an invoice cost, kept on the invoice when it's issued so a later
 * price change can't move it, and read by Finance to post the cost of the sale. Null when the
 * business doesn't use Inventory (its parts were never held as stock) or nothing on the invoice
 * is a stocked item. */
async function costOfPartsOn(core: Awaited<ReturnType<typeof coreClient>>, businessId: string, lines: { item_id: string; quantity: number }[]): Promise<number | null> {
  if (!(await hasModule(businessId, "inventory"))) return null;
  const { data: items, error } = await allRowsIn(lines.map((l) => l.item_id), (batch) => core
    .from("items")
    .select("id, cost_price")
    .eq("business_id", businessId)
    .in("kind", ["good", "part"])
    .in("id", batch));
  if (error) throw error;
  const costById = new Map<string, number>((items ?? []).map((i: { id: string; cost_price: number | string | null }) => [i.id, Number(i.cost_price ?? 0)]));
  const cost = lines.reduce((sum, l) => sum + Number(l.quantity) * (costById.get(l.item_id) ?? 0), 0);
  return cost > 0 ? Math.round(cost * 100) / 100 : null;
}

/** `draft -> issued`: mints a real sequential number (`core.next_number`, scope
 * `'invoice'`/`'INV'` -- the same scope F-4/F-5 already use for job-number-adjacent
 * counters, shared with `inventory` per F-1's own note: GST needs one continuous
 * invoice sequence per business regardless of which module issued it) and publishes
 * `document.issued` (00-MASTER-PLAN.md §6's own event catalogue: consumed by `gst` for
 * e-invoicing, S-2) with `requiredModule: 'gst'` so an unlicensed business's event
 * parks rather than failing permanently for lack of a registered handler -- same "buy
 * the module later and it still works" guarantee every other cross-module event in
 * this platform already gets. The invoice date is the day it's issued, not the day the
 * draft was started (CGST rule 46(c)). Idempotent past the first call. */
export async function issueInvoice(businessId: string, invoiceId: string): Promise<void> {
  await requireModule(businessId, "fsm");
  const core = await coreClient();
  const { data: doc, error } = await core.from("documents").select("status, party_id, source_ref").eq("id", invoiceId).eq("business_id", businessId).single();
  if (error) throw error;
  if (doc.status !== "draft") return;

  const lines = await listInvoiceLines(businessId, invoiceId);
  if (lines.length === 0) throw new Error("Add at least one charge before issuing the invoice.");
  const missingState = missingGstStateReason(await loadGstStates(core, businessId, doc.party_id), lines);
  if (missingState) throw new Error(missingState);
  // The customer's state or GSTIN may have been filled in since the last charge was added.
  await recomputeAndPersistTotals(businessId, invoiceId);
  const cost = await costOfPartsOn(core, businessId, lines);

  // ARK-62: numbered, dated and marked issued in one step in the database. No number back
  // means another click issued it first, and has told Finance.
  const fsm = await createFsmClient();
  const { data: number, error: issueError } = await fsm.rpc("issue_invoice", {
    p_business_id: businessId,
    p_invoice_id: invoiceId,
    p_cost_of_goods: cost,
  });
  if (issueError) throw issueError;
  if (!number) return;

  await publish({ businessId, type: "document.issued", payload: { invoiceId, docType: "invoice" }, requiredModule: "gst" });
}

/** The customer's email for an invoice's own job -- same resolution order (primary
 * contact, then the party's own email) as `estimates/mutations.ts#resolveRecipientEmail`
 * and `events/mutations.ts#resolveEventCustomerEmail`. */
async function resolveJobCustomerEmail(businessId: string, jobId: string): Promise<string> {
  const fsm = await createFsmClient();
  const { data: job, error } = await fsm.from("jobs").select("party_id, primary_contact_id").eq("id", jobId).eq("business_id", businessId).single();
  if (error) throw error;

  const core = await coreClient();
  if (job.primary_contact_id) {
    const { data: contact } = await core.from("party_contacts").select("email").eq("id", job.primary_contact_id).maybeSingle();
    if (contact?.email) return contact.email;
  }
  const { data: party } = await core.from("parties").select("email").eq("id", job.party_id).maybeSingle();
  if (!party?.email) throw new Error("No email on file for this customer -- add one to the customer or their primary contact before sending.");
  return party.email;
}

/** Sends the invoice by email (PRD §1.4: "Send by email/SMS" -- email-only, same
 * documented SMS gap as F-7's `notifyOnTheWay`). Issues the invoice first if it's still
 * a draft -- sending necessarily makes it real. Reuses `module-discovery`'s Resend
 * pattern exactly, same as F-4's `sendEstimate`/F-7's `notifyOnTheWay`. A 90-day token
 * expiry (no `estimate_expiry_days`-equivalent setting exists for invoices) -- generous
 * enough that a real customer never hits it, short enough not to be a permanent link. */
export async function sendInvoice(businessId: string, jobId: string, invoiceId: string): Promise<void> {
  await requireModule(businessId, "fsm");
  // Everything that can refuse the email comes before issuing, which can't be undone.
  const toEmail = await resolveJobCustomerEmail(businessId, jobId);
  // EMAIL-SMTP-01: the platform's SMTP mailbox (Platform admin → Keys).
  const fromAddress = (await platformSender())?.fromEmail;
  if (!fromAddress) throw new Error(EMAIL_NOT_SET_UP);

  await issueInvoice(businessId, invoiceId);

  const invoice = await getInvoice(businessId, invoiceId);
  if (!invoice) throw new Error("Invoice not found.");
  if (invoice.status === "voided") throw new Error("This invoice was voided and can no longer be sent.");

  const core = await coreClient();
  const { data: business } = await core.from("businesses").select("name, website, contact_email").eq("id", businessId).maybeSingle();
  const brandName = business?.name ?? "Your service provider";

  const rawToken = generatePortalToken();
  const expiresAt = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString();

  const fsm = await createFsmClient();
  const { error: tokenError } = await fsm
    .from("portal_tokens")
    .insert({ business_id: businessId, party_id: invoice.party_id, token_hash: hashPortalToken(rawToken), scope: "invoice", document_id: invoiceId, expires_at: expiresAt });
  if (tokenError) throw tokenError;

  const publicUrl = `${SITE_URL}/p/i/${rawToken}`;
  const body = `Your invoice from ${brandName} is ready.`;
  const action = { label: "View invoice", url: publicUrl };
  const result = await sendPlatformEmail({
    ...onBehalfOf(brandName, business?.contact_email),
    to: toEmail,
    subject: distinctSubject(`Invoice from ${brandName}`),
    text: renderEmailText(body, null, action),
    html: renderEmailHtml({ brandName, heading: "Your invoice", body, action, websiteUrl: business?.website ?? null, replyToEmail: business?.contact_email ?? fromAddress }),
  });
  if (result.status !== "sent") throw new Error(`Could not send the invoice email: ${result.reason}`);

  if (invoice.status === "issued") {
    const { error: sentError } = await core.from("documents").update({ status: "sent" }).eq("id", invoiceId);
    if (sentError) throw sentError;
  }
}

/** First view of a sent invoice on the public page flips it to `viewed` -- same
 * "never downgrades an already-further-along status" reasoning as
 * `estimates/mutations.ts#markEstimateViewed`; safe to call on every page load. */
export async function markInvoiceViewed(rawToken: string): Promise<void> {
  const token = await resolvePortalToken(rawToken, "invoice");
  const core = createCoreAdminClient({ schema: "core" });
  await core.from("documents").update({ status: "viewed" }).eq("id", token.documentId).eq("status", "sent");
}

/** Recomputes `status` from the live balance after a payment lands (PRD §1.4: "Manual
 * ... payments must be logged as a payment on the job before marking paid, or the
 * balance won't zero out" -- this is that exact wiring) or is voided (SEC-7). Never
 * moves away from `voided`. A void that leaves nothing paid sends a paid/partially-paid
 * invoice back to `issued`, rather than reconstructing whether it had been sent or viewed.
 * This is the only way an invoice becomes paid: a hand-set "paid" with no payment behind it
 * left the money owed in Finance (D-7). */
async function syncInvoiceStatusFromBalance(businessId: string, invoiceId: string): Promise<void> {
  const balance = await getDocumentBalance(invoiceId);
  if (!balance) return;
  const core = await coreClient();
  const { data: doc } = await core.from("documents").select("status").eq("id", invoiceId).maybeSingle();
  if (doc?.status === "voided") return;

  const status =
    balance.balance_amount <= 0
      ? "paid"
      : balance.paid_amount > 0
        ? "partially_paid"
        : doc?.status === "paid" || doc?.status === "partially_paid"
          ? "issued"
          : null;
  if (!status) return;
  const { error } = await core.from("documents").update({ status }).eq("id", invoiceId).eq("business_id", businessId);
  if (error) throw error;
}

async function allocatedBy(businessId: string, invoiceId: string, paymentId: string | undefined): Promise<number> {
  if (!paymentId) return 0;
  const core = await coreClient();
  const { data, error } = await core
    .from("payment_allocations")
    .select("amount")
    .eq("business_id", businessId)
    .eq("document_id", invoiceId)
    .eq("id", paymentId)
    .maybeSingle();
  if (error) throw error;
  return Number(data?.amount ?? 0);
}

/** "Record manual payment (cash/cheque/UPI/bank/card-offline)... partial payments"
 * (PRD §2 Invoicing row) -- reuses `core.payments`/`payment_allocations` (D-7) as-is,
 * zero new schema. */
export async function recordManualPayment(
  businessId: string,
  invoiceId: string,
  method: PaymentMethod,
  enteredAmount: number,
  reference?: string,
  notes?: string,
  /** ARK-63: made by the form, and the same on every retry, so one payment is recorded once. */
  paymentId?: string,
): Promise<void> {
  await requireModule(businessId, "fsm");
  const amount = Math.round(enteredAmount * 100) / 100;
  if (!(amount > 0)) throw new Error("Payment amount must be greater than zero.");
  const invoice = await getInvoice(businessId, invoiceId);
  if (!invoice) throw new Error("Invoice not found.");
  // A payment makes an invoice paid, and a draft made paid would never get a number, reach
  // Finance or be open to change again.
  if (invoice.status === "draft") throw new Error("Issue the invoice before recording a payment.");
  if (invoice.status === "voided") throw new Error("This invoice was voided and can't take a payment.");
  // Same rule as Inventory's invoices: more than is owed would leave Finance with a customer
  // in credit against an invoice that is already settled.
  const [balance, alreadyRecorded] = await Promise.all([getDocumentBalance(invoiceId), allocatedBy(businessId, invoiceId, paymentId)]);
  // On a retry this payment is already in the balance, so it isn't counted against itself.
  const owed = Math.round((Number(balance ? balance.balance_amount : invoice.total_amount) + alreadyRecorded) * 100) / 100;
  if (amount > owed) {
    throw new Error(owed > 0 ? `Only ₹${owed.toFixed(2)} is still owed on this invoice.` : "Nothing is owed on this invoice.");
  }

  const payment = await recordPayment({ id: paymentId, businessId, partyId: invoice.party_id, method, amount, reference: reference || null, notes: notes || null });
  await allocatePayment({ id: paymentId, businessId, paymentId: payment.id, documentId: invoiceId, amount });
  await syncInvoiceStatusFromBalance(businessId, invoiceId);
}

/** SEC-7: a recorded payment is corrected by voiding it, never by editing or deleting it.
 * `voidPayment` (core) decides who may and does the void -- `payments.void`, maker-checker,
 * a reason, the audit entry and Finance's reversal; this only scopes it to an invoice it
 * actually paid and brings the invoice's status back in line with its balance. */
export async function voidInvoicePayment(
  businessId: string,
  invoiceId: string,
  paymentId: string,
  reason: string,
): Promise<void> {
  await requireModule(businessId, "fsm");
  const invoice = await getInvoice(businessId, invoiceId);
  if (!invoice) throw new Error("Invoice not found.");
  const core = await coreClient();
  const { data: allocation, error } = await core
    .from("payment_allocations")
    .select("id")
    .eq("business_id", businessId)
    .eq("payment_id", paymentId)
    .eq("document_id", invoiceId)
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!allocation) throw new Error("That payment isn't applied to this invoice.");

  await voidPayment({ businessId, paymentId, reason });
  await syncInvoiceStatusFromBalance(businessId, invoiceId);
}

/** One id per invoice, so two voids at once can't raise two credit notes. */
const voidCreditNoteId = (invoiceId: string) => stableId(`fsm-void-credit-note:${invoiceId}`);

/** The credit note that voids an invoice, created once however often the void is retried. */
async function ensureVoidCreditNote(businessId: string, invoice: Invoice, reason?: string): Promise<string> {
  const core = await coreClient();
  const { data: existing, error: existingError } = await core
    .from("documents")
    .select("id")
    .eq("business_id", businessId)
    .eq("doc_type", "credit_note")
    .contains("source_ref", { invoice_id: invoice.id })
    .limit(1)
    .maybeSingle();
  if (existingError) throw existingError;
  if (existing) return existing.id;

  // The cost goes back with the sale: the job's replacement invoice records it again.
  const { data: original, error: originalError } = await core.from("documents").select("source_ref").eq("business_id", businessId).eq("id", invoice.id).maybeSingle();
  if (originalError) throw originalError;
  const cost = original?.source_ref?.cost_of_goods;

  const { data: number, error: numberError } = await core.rpc("next_number", { p_business_id: businessId, p_scope: "credit_note", p_prefix: "CN" });
  if (numberError) throw numberError;

  const id = voidCreditNoteId(invoice.id);
  const { error } = await core.from("documents").insert({
    id,
    business_id: businessId,
    doc_type: "credit_note",
    source_module: "fsm",
    source_ref: { invoice_id: invoice.id, ...(typeof cost === "number" ? { cost_of_goods: cost } : {}) },
    party_id: invoice.party_id,
    number,
    status: "issued",
    reason: reason?.trim() || null,
    subtotal: invoice.subtotal,
    discount_amount: invoice.discount_amount,
    shipping_amount: invoice.shipping_amount,
    cgst_amount: invoice.cgst_amount,
    sgst_amount: invoice.sgst_amount,
    igst_amount: invoice.igst_amount,
    total_amount: invoice.total_amount,
  });
  if (error) {
    // Another request may have got there first with the same credit note.
    const { data: raced } = await core.from("documents").select("id").eq("business_id", businessId).eq("id", id).maybeSingle();
    if (!raced) throw error;
  }
  return id;
}

/** "Void by adjusting charges" / "credit note, never by deletion -- GST requires the
 * audit trail" (PRD §1.4, §4: `issued|sent -> voided`). Header-only reversal (no
 * per-line detail on the credit note itself -- not required by the MUST scope, unlike
 * `inventory.create_credit_note()`'s own fuller version, which FSM can't call anyway:
 * it lives in the `inventory` schema, a module-boundary violation).
 *
 * ARK-29: the credit note is published as `document.issued`, which is what reverses the
 * sale in Finance's ledger. The invoice is marked voided last, so a void that stops part-way
 * can be tried again: it finds its credit note, and Finance posts each document once. A
 * draft was never issued, so there is nothing to credit. */
export async function voidInvoiceViaCreditNote(businessId: string, invoiceId: string, reason?: string): Promise<void> {
  await requireModule(businessId, "fsm");
  const invoice = await getInvoice(businessId, invoiceId);
  if (!invoice) throw new Error("Invoice not found.");
  if (invoice.status === "voided") return;
  if (invoice.status === "draft") throw new Error("This invoice hasn't been issued, so there is nothing to void. Change its charges instead.");

  const creditNoteId = await ensureVoidCreditNote(businessId, invoice, reason);
  await publish({ businessId, type: "document.issued", payload: { documentId: creditNoteId, docType: "credit_note" }, requiredModule: "gst" });

  const core = await coreClient();
  const { error: voidError } = await core.from("documents").update({ status: "voided" }).eq("id", invoiceId).eq("business_id", businessId);
  if (voidError) throw voidError;
}
