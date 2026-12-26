import { allRows, allRowsIn } from "@cofounderai/core/db/read-all";
import { cache } from "react";
import { createClient as createCoreClient } from "@cofounderai/core/db/server";
import { apportionTaxableValues, isValidGstin } from "@cofounderai/core/lib/gst";
import { NOT_ISSUED_STATUSES, taxableValueOf } from "../accounting/document-events";
import type {
  B2BInvoiceRow,
  B2CRegisterRow,
  BusinessGstFilingProfile,
  GstinRisk,
  HsnRegisterRow,
  PurchaseRegister,
  SalesCreditNoteRow,
  SalesRegister,
  SupplierRegisterRow,
} from "./types";

function coreClient() {
  return createCoreClient({ schema: "core" });
}

export const getBusinessGstFilingProfile = cache(async (businessId: string): Promise<BusinessGstFilingProfile> => {
  const supabase = await coreClient();
  const { data, error } = await supabase
    .from("business_settings")
    .select("gstin, gst_registration_type")
    .eq("business_id", businessId)
    .maybeSingle();
  if (error) throw error;
  return { gstin: data?.gstin ?? null, gst_registration_type: data?.gst_registration_type ?? "regular" };
});

/** Ported from stockpilot-ai-ops's gst-filing.tsx purchase-register useQuery + its
 * supplier-wise/HSN-wise summary computation, read from `core.documents`/`core.
 * document_lines` directly rather than through module-inventory's own compat views.
 *
 * ARK-25: reads supplier bills, less supplier credits. The port read purchase orders, but an
 * order is a commitment: input credit needs the supplier's tax invoice (CGST Act s.16(2)(a)),
 * which here is the bill, whether for stock or an expense. It is also what the ledger's input
 * GST is posted from, so the two agree.
 *
 * Every module's purchases count, not just Inventory's. The port carried a
 * `source_module='inventory'` filter over from StockPilot, where inventory was the whole
 * application; here it silently dropped any purchase raised elsewhere from the return.
 * See `getSalesRegister` for the same fix on the outward side, where it was costing real
 * money. */
export const getPurchaseRegister = cache(
  async (businessId: string, start: string, end: string): Promise<PurchaseRegister> => {
    const supabase = await coreClient();
    const { data: rows, error: billsError } = await allRows(() => supabase
      .from("documents")
      .select("id, doc_type, number, doc_date, party_id, source_ref, subtotal, discount_amount, shipping_amount, cgst_amount, sgst_amount, igst_amount")
      .eq("business_id", businessId)
      .in("doc_type", ["supplier_bill", "supplier_credit"])
      .not("status", "in", NOT_ISSUED_STATUSES)
      .gte("doc_date", start)
      .lte("doc_date", end)
      .order("doc_date"));
    if (billsError) throw billsError;
    // A supplier credit reduces what was bought, and the credit claimed on it.
    const bills = rows.map((row) => {
      const sign = row.doc_type === "supplier_credit" ? -1 : 1;
      return {
        ...row,
        sign,
        subtotal: sign * taxableValueOf(row),
        cgst_amount: sign * Number(row.cgst_amount),
        sgst_amount: sign * Number(row.sgst_amount),
        igst_amount: sign * Number(row.igst_amount),
      };
    });

    const partyIds = [...new Set(bills.map((bill) => bill.party_id).filter((id): id is string => !!id))];
    const [partiesRes, taxIdsRes] = await Promise.all([
      partyIds.length ? allRowsIn(partyIds, (batch) => supabase.from("parties").select("id, name").in("id", batch)) : Promise.resolve({ data: [], error: null }),
      partyIds.length ? allRowsIn(partyIds, (batch) => supabase.from("tax_identities").select("party_id, gstin").in("party_id", batch), "party_id") : Promise.resolve({ data: [], error: null }),
    ]);
    if (partiesRes.error) throw partiesRes.error;
    if (taxIdsRes.error) throw taxIdsRes.error;
    const partyNameById = new Map(partiesRes.data.map((p) => [p.id, p.name]));
    const gstinByPartyId = new Map(taxIdsRes.data.map((t) => [t.party_id, t.gstin]));

    const billIds = bills.map((bill) => bill.id);
    const { data: lines, error: linesError } = billIds.length
      ? await allRowsIn(billIds, (batch) => supabase.from("document_lines").select("document_id, item_id, quantity, unit_price, cgst_amount, sgst_amount, igst_amount").in("document_id", batch))
      : { data: [], error: null };
    if (linesError) throw linesError;

    const itemIds = [...new Set(lines.map((l) => l.item_id))];
    const { data: items, error: itemsError } = itemIds.length
      ? await allRowsIn(itemIds, (batch) => supabase.from("items").select("id, hsn_code").in("id", batch))
      : { data: [], error: null };
    if (itemsError) throw itemsError;
    const hsnByItemId = new Map(items.map((i) => [i.id, i.hsn_code]));

    const linesByBill = new Map<string, typeof lines>();
    for (const line of lines) {
      const arr = linesByBill.get(line.document_id) ?? [];
      arr.push(line);
      linesByBill.set(line.document_id, arr);
    }

    let taxableValue = 0;
    let cgst = 0;
    let sgst = 0;
    let igst = 0;
    const bySupplier = new Map<string, SupplierRegisterRow>();
    const byHsn = new Map<string, HsnRegisterRow>();
    const csvRows: PurchaseRegister["csvRows"] = [];

    for (const bill of bills) {
      taxableValue += bill.subtotal;
      cgst += bill.cgst_amount;
      sgst += bill.sgst_amount;
      igst += bill.igst_amount;

      const supplierName = (bill.party_id && partyNameById.get(bill.party_id)) || "Unknown supplier";
      const gstin = bill.party_id ? gstinByPartyId.get(bill.party_id) ?? null : null;
      const risk: GstinRisk = !gstin ? "missing" : !isValidGstin(gstin) ? "invalid" : "none";
      const supKey = `${supplierName}|${gstin ?? ""}`;
      const supEntry = bySupplier.get(supKey) ?? { name: supplierName, gstin, taxableValue: 0, tax: 0, risk };
      supEntry.taxableValue += bill.subtotal;
      supEntry.tax += bill.cgst_amount + bill.sgst_amount + bill.igst_amount;
      bySupplier.set(supKey, supEntry);

      // A bill entered by hand has no lines, so its value goes under the one code given for it.
      const billLines = linesByBill.get(bill.id) ?? [];
      const hsnParts = billLines.length
        ? billLines.map((line) => ({
            hsn: hsnByItemId.get(line.item_id) || "Unassigned",
            taxableValue: bill.sign * Number(line.quantity) * Number(line.unit_price),
            tax: bill.sign * (Number(line.cgst_amount) + Number(line.sgst_amount) + Number(line.igst_amount)),
          }))
        : [{ hsn: (bill.source_ref?.hsn_code as string | undefined) || "Unassigned", taxableValue: bill.subtotal, tax: bill.cgst_amount + bill.sgst_amount + bill.igst_amount }];
      for (const part of hsnParts) {
        const hsnEntry = byHsn.get(part.hsn) ?? { hsn: part.hsn, taxableValue: 0, tax: 0 };
        hsnEntry.taxableValue += part.taxableValue;
        hsnEntry.tax += part.tax;
        byHsn.set(part.hsn, hsnEntry);
      }

      csvRows.push({
        bill_number: bill.number,
        bill_date: bill.doc_date,
        supplier_name: supplierName,
        supplier_gstin: gstin,
        subtotal: bill.subtotal,
        cgst: bill.cgst_amount,
        sgst: bill.sgst_amount,
        igst: bill.igst_amount,
        gstinStatus: !gstin
          ? "No GSTIN — likely unregistered, check reverse charge"
          : !isValidGstin(gstin)
            ? "Invalid GSTIN — verify with supplier"
            : "OK",
      });
    }

    return {
      billCount: bills.length,
      billIds: bills.map((bill) => bill.id),
      taxableValue,
      cgst,
      sgst,
      igst,
      totalTax: cgst + sgst + igst,
      bySupplier: [...bySupplier.values()].sort((a, b) => b.tax - a.tax),
      byHsn: [...byHsn.values()].sort((a, b) => b.tax - a.tax),
      csvRows,
    };
  },
);

/**
 * Ported from stockpilot-ai-ops's gst-filing.tsx sales-register useQuery + its
 * B2B/B2C/HSN-wise/credit-note summary computation.
 *
 * Covers every module's outward supplies. The port carried StockPilot's
 * `source_module='inventory'` filter across, which made sense when inventory *was* the
 * application -- but in this platform Service raises invoices into the same
 * `core.documents` table, with GST computed on them by the same trigger. The filter
 * excluded every one of them from the return: a business doing service work was
 * understating its output tax by exactly that amount, and would have filed it.
 *
 * A GST return covers the supplies of the *business*, not of whichever module happened
 * to raise the paperwork, so there is no module filter here at all.
 */
export const getSalesRegister = cache(
  async (businessId: string, start: string, end: string): Promise<SalesRegister> => {
    const supabase = await coreClient();
    const { data: invoices, error: invoicesError } = await allRows(() => supabase
      .from("documents")
      .select("id, number, doc_date, party_id, subtotal, discount_amount, shipping_amount, cgst_amount, sgst_amount, igst_amount")
      .eq("business_id", businessId)
      .eq("doc_type", "invoice")
      .not("status", "in", NOT_ISSUED_STATUSES)
      .gte("doc_date", start)
      .lte("doc_date", end)
      .order("doc_date"));
    if (invoicesError) throw invoicesError;

    const partyIds = [...new Set(invoices.map((inv) => inv.party_id).filter((id): id is string => !!id))];
    const [partiesRes, taxIdsRes, addressesRes] = await Promise.all([
      partyIds.length ? allRowsIn(partyIds, (batch) => supabase.from("parties").select("id, name").in("id", batch)) : Promise.resolve({ data: [], error: null }),
      partyIds.length ? allRowsIn(partyIds, (batch) => supabase.from("tax_identities").select("party_id, gstin").in("party_id", batch), "party_id") : Promise.resolve({ data: [], error: null }),
      partyIds.length
        ? allRowsIn(partyIds, (batch) => supabase.from("addresses").select("party_id, state").in("party_id", batch).eq("kind", "billing").eq("is_primary", true))
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (partiesRes.error) throw partiesRes.error;
    if (taxIdsRes.error) throw taxIdsRes.error;
    if (addressesRes.error) throw addressesRes.error;
    const partyNameById = new Map(partiesRes.data.map((p) => [p.id, p.name]));
    const gstinByPartyId = new Map(taxIdsRes.data.map((t) => [t.party_id, t.gstin]));
    const stateByPartyId = new Map(addressesRes.data.map((a) => [a.party_id, a.state]));

    const invoiceIds = invoices.map((inv) => inv.id);
    const { data: lines, error: linesError } = invoiceIds.length
      ? await allRowsIn(invoiceIds, (batch) => supabase.from("document_lines").select("document_id, hsn_code, quantity, unit_price, cgst_amount, sgst_amount, igst_amount").in("document_id", batch))
      : { data: [], error: null };
    if (linesError) throw linesError;
    const linesByInvoice = new Map<string, typeof lines>();
    for (const line of lines) {
      const arr = linesByInvoice.get(line.document_id) ?? [];
      arr.push(line);
      linesByInvoice.set(line.document_id, arr);
    }

    const { data: creditNotesRaw, error: creditNotesError } = await allRows(() => supabase
      .from("documents")
      .select("id, number, doc_date, source_ref, subtotal, discount_amount, shipping_amount, cgst_amount, sgst_amount, igst_amount")
      .eq("business_id", businessId)
      .eq("doc_type", "credit_note")
      .not("status", "in", NOT_ISSUED_STATUSES)
      .gte("doc_date", start)
      .lte("doc_date", end)
      .order("doc_date"));
    if (creditNotesError) throw creditNotesError;
    const invoiceNumberById = new Map(invoices.map((inv) => [inv.id, inv.number]));

    let taxableValue = 0;
    let cgst = 0;
    let sgst = 0;
    let igst = 0;
    let missingGstinCount = 0;
    let invalidGstinCount = 0;
    const b2b: B2BInvoiceRow[] = [];
    const b2c = new Map<string, B2CRegisterRow>();
    const byHsn = new Map<string, HsnRegisterRow>();

    for (const inv of invoices) {
      taxableValue += taxableValueOf(inv);
      cgst += Number(inv.cgst_amount);
      sgst += Number(inv.sgst_amount);
      igst += Number(inv.igst_amount);

      const gstin = inv.party_id ? gstinByPartyId.get(inv.party_id) ?? null : null;
      const customerName = (inv.party_id && partyNameById.get(inv.party_id)) || "Unknown customer";
      const isB2B = !!gstin && isValidGstin(gstin);
      if (isB2B) {
        b2b.push({
          invoiceNumber: inv.number,
          invoiceDate: inv.doc_date,
          customerName,
          gstin: gstin!,
          taxableValue: taxableValueOf(inv),
          cgst: Number(inv.cgst_amount),
          sgst: Number(inv.sgst_amount),
          igst: Number(inv.igst_amount),
        });
      } else {
        if (!gstin) missingGstinCount++;
        else invalidGstinCount++;
        const state = (inv.party_id && stateByPartyId.get(inv.party_id)) || "Unknown";
        const entry = b2c.get(state) ?? { state, taxableValue: 0, tax: 0 };
        entry.taxableValue += taxableValueOf(inv);
        entry.tax += Number(inv.cgst_amount) + Number(inv.sgst_amount) + Number(inv.igst_amount);
        b2c.set(state, entry);
      }

      const invoiceLines = linesByInvoice.get(inv.id) ?? [];
      const lineTaxables = apportionTaxableValues(
        invoiceLines.map((line) => Number(line.quantity) * Number(line.unit_price)),
        Number(inv.discount_amount),
        Number(inv.shipping_amount),
      );
      for (const [i, line] of invoiceLines.entries()) {
        const hsn = line.hsn_code || "Unassigned";
        const lineTaxable = lineTaxables[i]!;
        const lineTax = Number(line.cgst_amount) + Number(line.sgst_amount) + Number(line.igst_amount);
        const hsnEntry = byHsn.get(hsn) ?? { hsn, taxableValue: 0, tax: 0 };
        hsnEntry.taxableValue += lineTaxable;
        hsnEntry.tax += lineTax;
        byHsn.set(hsn, hsnEntry);
      }
    }

    const creditNotes: SalesCreditNoteRow[] = creditNotesRaw.map((cn) => {
      const sourceRef = cn.source_ref as { sales_invoice_id?: string } | null;
      return {
        id: cn.id,
        credit_note_number: cn.number,
        credit_note_date: cn.doc_date,
        against_invoice_number: (sourceRef?.sales_invoice_id && invoiceNumberById.get(sourceRef.sales_invoice_id)) || "—",
        subtotal: taxableValueOf(cn),
        cgst: Number(cn.cgst_amount),
        sgst: Number(cn.sgst_amount),
        igst: Number(cn.igst_amount),
      };
    });
    const creditTaxableValue = creditNotes.reduce((s, cn) => s + cn.subtotal, 0);
    const creditTax = creditNotes.reduce((s, cn) => s + cn.cgst + cn.sgst + cn.igst, 0);

    return {
      invoiceCount: invoices.length,
      taxableValue,
      cgst,
      sgst,
      igst,
      totalTax: cgst + sgst + igst,
      missingGstinCount,
      invalidGstinCount,
      b2b: b2b.sort((a, b) => b.cgst + b.sgst + b.igst - (a.cgst + a.sgst + a.igst)),
      b2c: [...b2c.values()].sort((a, b) => b.tax - a.tax),
      byHsn: [...byHsn.values()].sort((a, b) => b.tax - a.tax),
      creditNotes,
      creditTaxableValue,
      creditTax,
      netTaxableValue: taxableValue - creditTaxableValue,
      netTax: cgst + sgst + igst - creditTax,
    };
  },
);
