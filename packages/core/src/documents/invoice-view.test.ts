import { describe, expect, it } from "vitest";
import { buildInvoiceView, type InvoiceRows } from "./invoice-view";

/** COMPLY-P0-04.6: what a customer's invoice shows, against CGST rules 46 and 49. */
function rows(over: Partial<InvoiceRows> = {}): InvoiceRows {
  return {
    document: {
      id: "d1", number: "INV/26-27/0001", status: "issued", payment_status: "unpaid", doc_date: "2026-12-24", due_date: null,
      subtotal: 1000, discount_amount: 0, shipping_amount: 0, cgst_amount: 90, sgst_amount: 90, igst_amount: 0, total_amount: 1180,
    },
    lines: [
      { id: "l1", name: "AC service", unit: "visit", hsn_code: "998717", quantity: 2, unit_price: 500, tax_rate: 18, taxable: true, cgst_amount: 90, sgst_amount: 90, igst_amount: 0 },
    ],
    business: { name: "Seller", address: "1 MG Road, Pune", contact_phone: null, contact_email: null, website: null },
    settings: { gstin: "27AAPFU0939F1ZV", state: "Maharashtra", gst_registration_type: "regular" },
    party: { name: "Buyer", email: null, phone: null },
    taxIdentity: { gstin: "27AAAAA0000A1Z5", state: "Maharashtra" },
    addresses: [{ kind: "billing", is_primary: true, formatted: "2 FC Road", city: "Pune", state: "Maharashtra", postal_code: "411004", country: null }],
    paidAmount: 0,
    creditedAmount: 0,
    ...over,
  };
}
const messages = (r: InvoiceRows) => buildInvoiceView(r).missing.map((m) => m.message).join(" | ");

describe("buildInvoiceView", () => {
  it("shows every rule 46 particular on a tax invoice, with nothing missing", () => {
    const view = buildInvoiceView(rows());
    expect(view).toMatchObject({
      title: "Tax Invoice",
      number: "INV/26-27/0001",
      date: "2026-12-24",
      seller: { address: "1 MG Road, Pune", gstin: "27AAPFU0939F1ZV", state: "Maharashtra (27)" },
      buyer: { address: "2 FC Road, Pune, Maharashtra, 411004", gstin: "27AAAAA0000A1Z5" },
      placeOfSupply: "Maharashtra (27)",
      reverseCharge: "No",
      taxes: [{ label: "CGST 9%", amount: 90 }, { label: "SGST 9%", amount: 90 }],
      balanceAmount: 1180,
      missing: [],
    });
    expect(view.lines[0]).toMatchObject({ hsnCode: "998717", unit: "visit", taxableValue: 1000, taxAmount: 180, total: 1180 });
  });

  it("names what the business hasn't recorded instead of inventing it", () => {
    const base = rows();
    const view = messages(
      rows({
        business: { ...base.business, address: " " },
        settings: null,
        lines: [{ ...base.lines[0]!, hsn_code: null }],
        addresses: [],
      }),
    );
    expect(view).toContain("Your business address");
    expect(view).toContain("Your GSTIN");
    expect(view).toContain("The customer's address");
    expect(buildInvoiceView(rows({ settings: null })).title).toBe("Invoice");
    expect(messages(rows({ lines: [{ ...base.lines[0]!, hsn_code: null }] }))).toBe("HSN/SAC code for AC service");
  });

  it("says when GST was left off because a state wasn't known", () => {
    const base = rows();
    const untaxed = {
      document: { ...base.document, cgst_amount: 0, sgst_amount: 0, total_amount: 1000 },
      lines: [{ ...base.lines[0]!, cgst_amount: 0, sgst_amount: 0 }],
      taxIdentity: null,
    };
    expect(messages(rows(untaxed))).toContain("customer's state wasn't known");
    expect(buildInvoiceView(rows(untaxed)).reverseCharge).toBeNull();
  });

  it("groups tax by rate, and calls it IGST or UTGST where that applies", () => {
    const line = rows().lines[0]!;
    const igst = (id: string, rate: number, amount: number) => ({ ...line, id, tax_rate: rate, cgst_amount: 0, sgst_amount: 0, igst_amount: amount });
    expect(buildInvoiceView(rows({ lines: [igst("a", 18, 10), igst("b", 5, 3), igst("c", 18, 5)] })).taxes).toEqual([
      { label: "IGST 5%", amount: 3 },
      { label: "IGST 18%", amount: 15 },
    ]);
    const chandigarh = rows({ settings: { gstin: "04AAPFU0939F1ZV", state: "Chandigarh", gst_registration_type: "regular" } });
    expect(buildInvoiceView(chandigarh).taxes[1]!.label).toBe("UTGST 9%");
  });

  it("gives a composition business a bill of supply with its required statement", () => {
    const view = buildInvoiceView(rows({ settings: { gstin: "27AAPFU0939F1ZV", state: "Maharashtra", gst_registration_type: "composition" } }));
    expect(view.title).toBe("Bill of Supply");
    expect(view.declaration).toMatch(/not eligible to collect tax/);
    expect(view.missing.map((m) => m.message).join()).toContain("composition business can't collect it");
  });

  it("asks for an unregistered buyer's address only from 50,000 rupees", () => {
    const base = rows({ addresses: [], taxIdentity: { gstin: null, state: "Maharashtra" } });
    expect(messages(base)).toBe("");
    expect(messages({ ...base, document: { ...base.document, subtotal: 50_000 } })).toBe("The customer's address");
  });

  it("has no date while a draft, and nets payments and credit notes off the balance", () => {
    const { document } = rows();
    expect(buildInvoiceView(rows({ document: { ...document, status: "draft", number: null } }))).toMatchObject({ title: "Draft invoice", date: null });
    expect(buildInvoiceView(rows({ paidAmount: 100, creditedAmount: 80 })).balanceAmount).toBe(1000);
    expect(buildInvoiceView(rows({ paidAmount: 1180 }))).toMatchObject({ isPaid: true, balanceAmount: 0 });
    expect(buildInvoiceView(rows({ document: { ...document, payment_status: "partial" } })).balanceAmount).toBeNull();
  });
});
