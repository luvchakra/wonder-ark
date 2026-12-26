import { allRows } from "@cofounderai/core/db/read-all";
import { createClient as createCoreClient } from "@cofounderai/core/db/server";
import { isGstCharge, loadGstStates, missingGstStateReason } from "@cofounderai/core/documents/gst-states";
import { drainSoon } from "@cofounderai/core/events/drain-soon";
import { publish } from "@cofounderai/core/events/mutations";
import { apportionTaxableValues, computeLineGst } from "@cofounderai/core/lib/gst";
import { createClient } from "../../db/server";
import { refreshPaymentStatusAfterCredit } from "./payments";

/**
 * ARK-30: an invoice copies its order's tax, and an order saved while a state was missing
 * has none. Refuses while a state is still missing, and fills in the tax once both are known,
 * on the basis `createSalesOrder` uses. Done on the order, before the invoice exists, so a
 * failure here leaves nothing issued.
 */
async function ensureOrderGst(salesOrderId: string): Promise<void> {
  const core = await createCoreClient({ schema: "core" });
  const { data: order, error: orderError } = await core
    .from("documents")
    .select("business_id, party_id, discount_amount, shipping_amount")
    .eq("id", salesOrderId)
    .eq("doc_type", "sales_order")
    .maybeSingle();
  if (orderError) throw orderError;
  if (!order) throw new Error("Sales order not found");

  const { data: lines, error: linesError } = await allRows(() => core
    .from("document_lines")
    .select("id, quantity, unit_price, tax_rate, taxable, cgst_amount, sgst_amount, igst_amount")
    .eq("document_id", salesOrderId));
  if (linesError) throw linesError;

  const states = await loadGstStates(core, order.business_id, order.party_id);
  const missing = missingGstStateReason(states, lines);
  if (missing) throw new Error(missing);
  if (states.registrationType !== "regular") return;

  const taxableValues = apportionTaxableValues(
    lines.map((l) => Number(l.quantity) * Number(l.unit_price)),
    Number(order.discount_amount),
    Number(order.shipping_amount),
  );
  for (const [i, line] of lines.entries()) {
    if (!isGstCharge(line) || Number(line.cgst_amount) + Number(line.sgst_amount) + Number(line.igst_amount) !== 0) continue;
    const gst = computeLineGst({
      taxableValue: taxableValues[i]!,
      gstRatePercent: Number(line.tax_rate),
      sellerStateCode: states.sellerStateCode,
      buyerStateCode: states.buyerStateCode,
    });
    const { data: updated, error } = await core
      .from("document_lines")
      .update({ cgst_amount: gst.cgstAmount, sgst_amount: gst.sgstAmount, igst_amount: gst.igstAmount })
      .eq("id", line.id)
      .select("id");
    if (error) throw error;
    // Row security refuses an update by matching no rows, not with an error.
    if (!updated?.length) throw new Error("This order was saved without GST, and you don't have permission to add it.");
  }
}

/** Ported from stockpilot-ai-ops's `generateInvoice` mutation -- calls SP-3b's existing
 * generate_sales_invoice() RPC, which copies the order's header totals + line-level tax
 * snapshots. Returns the new invoice id (the UI opens its detail view immediately).
 *
 * Also publishes `document.issued` (S-2, 00-MASTER-PLAN.md §6's event catalogue --
 * "fsm, inventory -> gst (e-invoice)"), the counterpart to
 * `module-fsm/lib/invoices/mutations.ts#issueInvoice`'s own publish call: a generated
 * sales invoice has no separate later "issue" step in this module's own model (there is
 * no `status='issued'` transition anywhere in `generate_sales_invoice()` -- a generated
 * invoice is immediately final, tracked by `payment_status` instead), so "generated" is
 * this module's own equivalent of "issued". `requiredModule: 'gst'` parks the event for
 * an unlicensed business rather than failing it permanently for lack of a handler. */
export async function generateSalesInvoice(salesOrderId: string): Promise<string> {
  await ensureOrderGst(salesOrderId);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("generate_sales_invoice", { _document_id: salesOrderId });
  if (error) throw error;
  const invoiceId = data as string;

  const core = await createCoreClient({ schema: "core" });
  const { data: invoice, error: invoiceError } = await core.from("documents").select("business_id").eq("id", invoiceId).single();
  if (invoiceError) throw invoiceError;

  await publish({ businessId: invoice.business_id, type: "document.issued", payload: { invoiceId, docType: "invoice" }, requiredModule: "gst" });

  return invoiceId;
}

export type CreateCreditNoteInput = { isFull: boolean; subtotal?: number | null; reason?: string | null };

/** Ported from stockpilot-ai-ops's `createCreditNote` mutation -- calls the
 * create_credit_note() RPC added by the sales-returns-workflow migration, which derives
 * a full credit note's tax as whatever remains uncredited and a partial one's
 * proportionally to the invoice's own rate. The function queues the credit note for Finance
 * itself (ARK-24); this only has it acted on now instead of at the daily run. */
export async function createCreditNote(businessId: string, invoiceId: string, input: CreateCreditNoteInput): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("create_credit_note", {
    _invoice_id: invoiceId,
    _is_full: input.isFull,
    _subtotal: input.isFull ? null : input.subtotal ?? null,
    _reason: input.reason || null,
  });
  if (error) throw error;
  drainSoon(businessId);
  await refreshPaymentStatusAfterCredit(businessId, invoiceId);
}
