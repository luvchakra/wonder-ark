import { beforeEach, describe, expect, it, vi } from "vitest";

/** ARK-25 / ARK-23: which documents reach the GST registers and returns, and at what value. */
type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown>[]> }));

vi.mock("@cofounderai/core/db/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      const filters: ((r: Row) => boolean)[] = [];
      let page = [0, 999] as [number, number];
      const api = {
        select: () => api,
        eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), api),
        in: (c: string, vs: unknown[]) => (filters.push((r) => vs.includes(r[c])), api),
        not: (c: string, _op: string, list: string) => (filters.push((r) => !list.slice(1, -1).split(",").includes(String(r[c]))), api),
        gte: (c: string, v: string) => (filters.push((r) => String(r[c]) >= v), api),
        lte: (c: string, v: string) => (filters.push((r) => String(r[c]) <= v), api),
        order: () => api,
        range: (from: number, to: number) => ((page = [from, to]), api),
        // As the live database: never more than 1,000 rows, whatever was asked for.
        then: (resolve: (v: unknown) => unknown) =>
          resolve({
            data: (db.tables[table] ?? []).filter((r) => filters.every((f) => f(r))).slice(page[0], Math.min(page[1] + 1, page[0] + 1000)),
            error: null,
          }),
      };
      return api;
    },
  }),
}));
vi.mock("../tax-registrations/queries", () => ({ getPrimaryTaxRegistration: async () => null }));

import { resolveOutwardDocuments } from "../returns/shared/queries";
import { getPurchaseRegister, getSalesRegister } from "./queries";

const B = "biz-1";
const doc = (id: string, doc_type: string, status: string, subtotal: number, over: Row = {}): Row => ({
  id, business_id: B, doc_type, status, number: id, doc_date: "2026-05-10", party_id: "p1", source_ref: {},
  subtotal, discount_amount: 0, shipping_amount: 0, cgst_amount: subtotal * 0.09, sgst_amount: subtotal * 0.09, igst_amount: 0,
  total_amount: subtotal * 1.18, ...over,
});
const period = [B, "2026-05-01", "2026-05-31"] as const;

beforeEach(() => {
  db.tables = { parties: [{ id: "p1", name: "Party" }], tax_identities: [], addresses: [], items: [], document_lines: [], documents: [] };
});

describe("the sales register", () => {
  it("leaves out drafts and cancelled documents, and keeps a voided invoice with its credit note", async () => {
    db.tables.documents = [
      doc("i1", "invoice", "issued", 1000),
      doc("i2", "invoice", "draft", 5000),
      doc("i3", "invoice", "cancelled", 5000),
      doc("i4", "invoice", "voided", 300),
      doc("c1", "credit_note", "issued", 300),
      doc("c2", "credit_note", "draft", 700),
    ];
    const register = await getSalesRegister(...period);
    expect(register).toMatchObject({ invoiceCount: 2, taxableValue: 1300, creditTaxableValue: 300, netTaxableValue: 1000, netTax: 180 });
    expect((await resolveOutwardDocuments(...period)).map((d) => d.documentId)).toEqual(["i1", "i4", "c1"]);
  });

  it("reports the value after discount and with shipping, and the HSN rows add up to it", async () => {
    db.tables.documents = [doc("i1", "invoice", "issued", 500, { discount_amount: 100, shipping_amount: 20 })];
    const line = { document_id: "i1", quantity: 1, cgst_amount: 0, sgst_amount: 0, igst_amount: 0 };
    db.tables.document_lines = [{ ...line, hsn_code: "11", unit_price: 300 }, { ...line, hsn_code: "22", unit_price: 200 }];
    const register = await getSalesRegister(...period);
    expect(register.taxableValue).toBe(420);
    expect(Object.fromEntries(register.byHsn.map((h) => [h.hsn, h.taxableValue]))).toEqual({ "11": 252, "22": 168 });
    const [outward] = await resolveOutwardDocuments(...period);
    expect(outward!.taxableValue).toBe(420);
    expect(outward!.lines.map((l) => l.taxableValue)).toEqual([252, 168]);
  });
});

describe("a period with more than 1,000 documents", () => {
  it("counts every invoice and bill in the registers and the return", async () => {
    db.tables.documents = [
      ...Array.from({ length: 1205 }, (_, i) => doc(`i${i}`, "invoice", "issued", 100)),
      ...Array.from({ length: 1101 }, (_, i) => doc(`b${i}`, "supplier_bill", "posted", 10)),
    ];
    db.tables.document_lines = Array.from({ length: 1205 }, (_, i) => ({ document_id: `i${i}`, hsn_code: "11", quantity: 1, unit_price: 100, cgst_amount: 9, sgst_amount: 9, igst_amount: 0 }));
    const sales = await getSalesRegister(...period);
    expect(sales).toMatchObject({ invoiceCount: 1205, taxableValue: 120500 });
    expect(sales.byHsn).toEqual([expect.objectContaining({ hsn: "11", taxableValue: 120500 })]);
    expect((await getPurchaseRegister(...period)).taxableValue).toBe(11010);
    expect(await resolveOutwardDocuments(...period)).toHaveLength(1205);
  });
});

describe("the purchase register", () => {
  it("claims credit on bills and expenses less supplier credits, never on purchase orders", async () => {
    db.tables.documents = [
      doc("po", "purchase_order", "received", 9000),
      doc("b1", "supplier_bill", "posted", 1000),
      doc("b2", "supplier_bill", "paid", 200, { source_ref: { kind: "expense" } }),
      doc("b3", "supplier_bill", "draft", 4000),
      doc("s1", "supplier_credit", "issued", 100),
    ];
    const register = await getPurchaseRegister(...period);
    expect(register.billIds).toEqual(["b1", "b2", "s1"]);
    expect(register.taxableValue).toBe(1100);
    expect(register.totalTax).toBeCloseTo(198);
    expect(register.bySupplier[0]!.taxableValue).toBe(1100);
    expect(register.byHsn).toEqual([{ hsn: "Unassigned", taxableValue: 1100, tax: expect.closeTo(198) }]);
  });

  it("puts a hand-entered bill under the HSN code given for it", async () => {
    db.tables.documents = [
      doc("b1", "supplier_bill", "posted", 1000, { source_ref: { kind: "bill", hsn_code: "8471" } }),
      doc("b2", "supplier_bill", "posted", 200, { source_ref: { kind: "bill" } }),
    ];
    const { byHsn } = await getPurchaseRegister(...period);
    expect(Object.fromEntries(byHsn.map((h) => [h.hsn, h.taxableValue]))).toEqual({ "8471": 1000, Unassigned: 200 });
  });
});
