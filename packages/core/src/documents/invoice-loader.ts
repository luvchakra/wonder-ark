import { buildInvoiceView, type InvoiceRows, type InvoiceSource, type InvoiceView } from "./invoice-view";

// Untyped like every other `.from(table)` caller against these schemas (Database = any).
type CoreClient = any;

const DOCUMENT_COLUMNS =
  "id, number, status, payment_status, doc_date, due_date, party_id, subtotal, discount_amount, shipping_amount, cgst_amount, sgst_amount, igst_amount, total_amount";

/**
 * One invoice as its customer sees it (COMPLY-P0-04.6). Every read is filtered by
 * `businessId`, because the public page passes the service-role client, which RLS doesn't
 * limit: its business and document come from a verified link, never from the visitor. The
 * signed-in pages pass the caller's own client. Null when there is no such invoice.
 */
export async function loadInvoiceView(
  core: CoreClient,
  businessId: string,
  invoiceId: string,
  source: InvoiceSource,
): Promise<InvoiceView | null> {
  const { data: doc, error: docError } = await core
    .from("documents")
    .select(DOCUMENT_COLUMNS)
    .eq("id", invoiceId)
    .eq("business_id", businessId)
    .eq("doc_type", "invoice")
    .eq("source_module", source)
    .maybeSingle();
  if (docError) throw docError;
  if (!doc) return null;

  const [linesRes, businessRes, settingsRes, partyRes, taxRes, addressesRes, balanceRes, creditRes] = await Promise.all([
    core
      .from("document_lines")
      .select("id, item_id, quantity, unit_price, tax_rate, taxable, hsn_code, cgst_amount, sgst_amount, igst_amount")
      .eq("business_id", businessId)
      .eq("document_id", invoiceId)
      .order("sort_order")
      .order("created_at"),
    core.from("businesses").select("name, address, contact_phone, contact_email, website").eq("id", businessId).single(),
    core.from("business_settings").select("gstin, state, gst_registration_type").eq("business_id", businessId).maybeSingle(),
    core.from("parties").select("name, email, phone").eq("id", doc.party_id).eq("business_id", businessId).single(),
    core.from("tax_identities").select("gstin, state").eq("party_id", doc.party_id).eq("business_id", businessId).maybeSingle(),
    core
      .from("addresses")
      .select("kind, is_primary, formatted, city, state, postal_code, country")
      .eq("party_id", doc.party_id)
      .eq("business_id", businessId),
    core.from("document_balances").select("paid_amount").eq("document_id", invoiceId).eq("business_id", businessId).maybeSingle(),
    core
      .from("documents")
      .select("total_amount")
      .eq("business_id", businessId)
      .eq("doc_type", "credit_note")
      .contains("source_ref", source === "inventory" ? { sales_invoice_id: invoiceId } : { invoice_id: invoiceId }),
  ]);
  for (const res of [linesRes, businessRes, settingsRes, partyRes, taxRes, addressesRes, balanceRes, creditRes]) {
    if (res.error) throw res.error;
  }

  const itemIds = [...new Set(linesRes.data.map((l: { item_id: string }) => l.item_id))];
  const itemsRes = itemIds.length
    ? await core.from("items").select("id, name, unit, hsn_code").eq("business_id", businessId).in("id", itemIds)
    : { data: [], error: null };
  if (itemsRes.error) throw itemsRes.error;
  type Item = { id: string; name: string; unit: string | null; hsn_code: string | null };
  const itemById = new Map<string, Item>(itemsRes.data.map((i: Item) => [i.id, i]));

  const rows: InvoiceRows = {
    document: {
      ...doc,
      subtotal: Number(doc.subtotal),
      discount_amount: Number(doc.discount_amount),
      shipping_amount: Number(doc.shipping_amount),
      cgst_amount: Number(doc.cgst_amount),
      sgst_amount: Number(doc.sgst_amount),
      igst_amount: Number(doc.igst_amount),
      total_amount: Number(doc.total_amount),
    },
    lines: linesRes.data.map((l: Record<string, unknown>) => {
      const item = itemById.get(l.item_id as string);
      return {
        id: l.id as string,
        name: item?.name ?? "Item",
        unit: item?.unit ?? null,
        // The code saved on the line, else the item's own (a line made before it had one).
        hsn_code: (l.hsn_code as string | null) || item?.hsn_code || null,
        quantity: Number(l.quantity),
        unit_price: Number(l.unit_price),
        tax_rate: Number(l.tax_rate),
        taxable: Boolean(l.taxable),
        cgst_amount: Number(l.cgst_amount),
        sgst_amount: Number(l.sgst_amount),
        igst_amount: Number(l.igst_amount),
      };
    }),
    business: businessRes.data,
    settings: settingsRes.data,
    party: partyRes.data,
    taxIdentity: taxRes.data,
    addresses: addressesRes.data,
    paidAmount: Number(balanceRes.data?.paid_amount ?? 0),
    creditedAmount: creditRes.data.reduce((sum: number, c: { total_amount: number }) => sum + Number(c.total_amount), 0),
  };
  return buildInvoiceView(rows);
}
