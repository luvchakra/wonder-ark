import { GST_STATE_CODES, apportionTaxableValues, resolveStateCode, roundCurrency } from "../lib/gst";

/**
 * COMPLY-P0-04.6 (GST Invoice Validation), F-8 and SP-7: what an invoice given to a customer
 * must show, for every module that issues one. Pure: `invoice-loader.ts` reads the rows, this
 * decides how they appear, and `components/documents/invoice-document.tsx` lays them out.
 *
 * The particulars are those of CGST Rules 2017, rule 46 (tax invoice) and rule 49 (bill of
 * supply). Nothing is invented: a detail the business hasn't recorded is left off the invoice
 * and named in `missing`, which only the business sees. A complete list is not a claim that
 * the invoice is legally compliant.
 */

export type InvoiceSource = "fsm" | "inventory";

export type InvoiceRows = {
  document: {
    id: string;
    number: string | null;
    status: string;
    payment_status: string | null;
    doc_date: string;
    due_date: string | null;
    subtotal: number;
    discount_amount: number;
    shipping_amount: number;
    cgst_amount: number;
    sgst_amount: number;
    igst_amount: number;
    total_amount: number;
  };
  lines: {
    id: string;
    name: string;
    unit: string | null;
    hsn_code: string | null;
    quantity: number;
    unit_price: number;
    tax_rate: number;
    taxable: boolean;
    cgst_amount: number;
    sgst_amount: number;
    igst_amount: number;
  }[];
  business: { name: string; address: string | null; contact_phone: string | null; contact_email: string | null; website: string | null };
  settings: { gstin: string | null; state: string | null; gst_registration_type: string | null } | null;
  party: { name: string; email: string | null; phone: string | null };
  taxIdentity: { gstin: string | null; state: string | null } | null;
  addresses: {
    kind: string;
    is_primary: boolean;
    formatted: string | null;
    city: string | null;
    state: string | null;
    postal_code: string | null;
    country: string | null;
  }[];
  paidAmount: number;
  /** Credit notes issued against this invoice. */
  creditedAmount: number;
};

export type InvoiceMissing = { where: "business" | "gst_profile" | "customer" | "lines"; message: string };

export type InvoiceParty = { name: string; address: string | null; state: string | null; gstin: string | null };

export type InvoiceView = {
  title: "Tax Invoice" | "Bill of Supply" | "Invoice" | "Draft invoice";
  number: string | null;
  date: string | null;
  dueDate: string | null;
  isDraft: boolean;
  isVoided: boolean;
  seller: InvoiceParty & { phone: string | null; email: string | null; website: string | null };
  buyer: InvoiceParty;
  /** Only when goods go somewhere other than the buyer's own address. */
  deliveryAddress: string | null;
  placeOfSupply: string | null;
  /** "No" once GST is charged on the invoice itself; null when it charges none. */
  reverseCharge: "No" | null;
  /** The statement a composition dealer's bill of supply must carry. */
  declaration: string | null;
  lines: {
    id: string;
    name: string;
    hsnCode: string | null;
    quantity: number;
    unit: string | null;
    unitPrice: number;
    taxableValue: number;
    taxRate: number;
    taxAmount: number;
    total: number;
  }[];
  subtotal: number;
  taxes: { label: string; amount: number }[];
  shipping: number;
  discount: number;
  total: number;
  isPaid: boolean;
  creditedAmount: number;
  paidAmount: number;
  /** Null when the invoice is marked partly paid but no payment says how much. */
  balanceAmount: number | null;
  missing: InvoiceMissing[];
};

/** Rule 46(e): below this, an unregistered buyer's address isn't required. */
const UNREGISTERED_BUYER_ADDRESS_FROM = 50_000;

/** Union territories without a legislature charge UTGST where a state charges SGST. */
const UTGST_CODES = new Set(["04", "26", "31", "35", "38"]);

const COMPOSITION_DECLARATION = "Composition taxable person, not eligible to collect tax on supplies.";

const text = (value: string | null | undefined): string | null => value?.trim() || null;

type AddressRow = InvoiceRows["addresses"][number];

function addressText(address: AddressRow | undefined): string | null {
  if (!address) return null;
  const formatted = text(address.formatted);
  const parts = [address.city, address.state, address.postal_code].map(text).filter((p): p is string => p !== null);
  if (!formatted) return parts.join(", ") || null;
  const extra = parts.filter((p) => !formatted.toLowerCase().includes(p.toLowerCase()));
  return [formatted, ...extra].join(", ");
}

function stateLabel(code: string | null): string | null {
  return code ? `${GST_STATE_CODES[code]} (${code})` : null;
}

const percent = (rate: number) => `${Number(rate.toFixed(3))}%`;

/** One row per tax and rate, e.g. "CGST 9%": rule 46(l) and (m) want both. */
function taxRows(lines: InvoiceRows["lines"], sellerStateCode: string | null): InvoiceView["taxes"] {
  const stateTax = sellerStateCode && UTGST_CODES.has(sellerStateCode) ? "UTGST" : "SGST";
  const amounts = new Map<string, number>();
  const add = (label: string, amount: number) => {
    if (amount > 0) amounts.set(label, roundCurrency((amounts.get(label) ?? 0) + amount));
  };
  for (const line of [...lines].sort((a, b) => a.tax_rate - b.tax_rate)) {
    add(`CGST ${percent(line.tax_rate / 2)}`, line.cgst_amount);
    add(`${stateTax} ${percent(line.tax_rate / 2)}`, line.sgst_amount);
    add(`IGST ${percent(line.tax_rate)}`, line.igst_amount);
  }
  return [...amounts].map(([label, amount]) => ({ label, amount }));
}

export function buildInvoiceView(rows: InvoiceRows): InvoiceView {
  const { document: doc, lines, business, settings, party, taxIdentity, addresses } = rows;

  const registration = settings?.gst_registration_type ?? "regular";
  const isUnregistered = registration === "unregistered";
  const isComposition = registration === "composition";
  const sellerGstin = isUnregistered ? null : text(settings?.gstin);
  const sellerStateCode = resolveStateCode(settings?.state, settings?.gstin);
  const buyerGstin = text(taxIdentity?.gstin);

  const pick = (kind: string) => addresses.find((a) => a.kind === kind && a.is_primary) ?? addresses.find((a) => a.kind === kind);
  const mainAddress = pick("billing") ?? pick("service") ?? pick("shipping");
  const buyerAddress = addressText(mainAddress);
  const shippingAddress = addressText(pick("shipping"));
  // The same state the CGST/SGST or IGST split was worked out from, then the address's own.
  const buyerStateCode = resolveStateCode(taxIdentity?.state, taxIdentity?.gstin) ?? resolveStateCode(mainAddress?.state, null);

  const isDraft = doc.status === "draft";
  const totalTax = roundCurrency(doc.cgst_amount + doc.sgst_amount + doc.igst_amount);
  const ratedLines = lines.filter((l) => l.taxable && l.tax_rate > 0);
  const chargesGst = totalTax > 0 || ratedLines.length > 0;

  const title: InvoiceView["title"] = isDraft
    ? "Draft invoice"
    : !sellerGstin
      ? "Invoice"
      : isComposition || !chargesGst
        ? "Bill of Supply"
        : "Tax Invoice";

  const missing: InvoiceMissing[] = [];
  if (!text(business.address)) missing.push({ where: "business", message: "Your business address" });
  if (!isUnregistered && !sellerGstin) missing.push({ where: "gst_profile", message: "Your GSTIN, if you're registered for GST" });
  if (isUnregistered && totalTax > 0) {
    missing.push({ where: "gst_profile", message: "This invoice charges GST, but your GST profile says you're unregistered" });
  }
  if (isComposition && totalTax > 0) {
    missing.push({ where: "gst_profile", message: "This invoice charges GST, but a composition business can't collect it" });
  }
  if (!buyerAddress && (buyerGstin || doc.subtotal >= UNREGISTERED_BUYER_ADDRESS_FROM)) {
    missing.push({ where: "customer", message: "The customer's address" });
  }
  if (sellerGstin && !isComposition && ratedLines.length > 0 && totalTax === 0) {
    missing.push(
      sellerStateCode
        ? { where: "customer", message: "GST wasn't added, because the customer's state wasn't known" }
        : { where: "gst_profile", message: "GST wasn't added, because your state wasn't known" },
    );
  } else if (sellerGstin && !buyerStateCode) {
    missing.push({ where: "customer", message: "The customer's state (place of supply)" });
  }
  const uncoded = lines.filter((l) => !text(l.hsn_code));
  if (sellerGstin && uncoded.length > 0) {
    missing.push({ where: "lines", message: `HSN/SAC code for ${uncoded.map((l) => l.name).join(", ")}` });
  }

  const total = doc.total_amount;
  const taxableValues = apportionTaxableValues(lines.map((l) => l.quantity * l.unit_price), doc.discount_amount, doc.shipping_amount);
  const isPaid = doc.status === "paid" || doc.payment_status === "paid" || (rows.paidAmount > 0 && rows.paidAmount + rows.creditedAmount >= total);

  return {
    title,
    number: doc.number,
    date: isDraft ? null : doc.doc_date,
    dueDate: doc.due_date,
    isDraft,
    isVoided: doc.status === "voided",
    seller: {
      name: business.name,
      address: text(business.address),
      state: stateLabel(sellerStateCode),
      gstin: sellerGstin,
      phone: text(business.contact_phone),
      email: text(business.contact_email),
      website: text(business.website),
    },
    buyer: { name: party.name, address: buyerAddress, state: stateLabel(buyerStateCode), gstin: buyerGstin },
    deliveryAddress: shippingAddress && shippingAddress !== buyerAddress ? shippingAddress : null,
    placeOfSupply: sellerGstin ? stateLabel(buyerStateCode) : null,
    reverseCharge: sellerGstin && totalTax > 0 ? "No" : null,
    declaration: sellerGstin && isComposition ? COMPOSITION_DECLARATION : null,
    lines: lines.map((l, i) => {
      const taxableValue = taxableValues[i]!;
      const taxAmount = roundCurrency(l.cgst_amount + l.sgst_amount + l.igst_amount);
      return {
        id: l.id,
        name: l.name,
        hsnCode: text(l.hsn_code),
        quantity: l.quantity,
        unit: text(l.unit),
        unitPrice: l.unit_price,
        taxableValue,
        taxRate: l.taxable ? l.tax_rate : 0,
        taxAmount,
        total: roundCurrency(taxableValue + taxAmount),
      };
    }),
    subtotal: doc.subtotal,
    taxes: taxRows(lines, sellerStateCode),
    shipping: doc.shipping_amount,
    discount: doc.discount_amount,
    total,
    isPaid,
    creditedAmount: rows.creditedAmount,
    paidAmount: rows.paidAmount,
    balanceAmount: isPaid
      ? 0
      : doc.payment_status === "partial" && rows.paidAmount === 0
        ? null
        : Math.max(0, roundCurrency(total - rows.creditedAmount - rows.paidAmount)),
    missing,
  };
}
