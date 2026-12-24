import { beforeEach, describe, expect, it, vi } from "vitest";
import { createInvoiceLinkToken, INVOICE_LINK_DAYS, verifyInvoiceLinkToken } from "./invoice-link";

const BUSINESS = "11111111-1111-4111-8111-111111111111";
const INVOICE = "22222222-2222-4222-8222-222222222222";
const OTHER = "33333333-3333-4333-8333-333333333333";

describe("invoice links (SP-7)", () => {
  beforeEach(() => vi.stubEnv("API_KEY_ENCRYPTION_SECRET", Buffer.alloc(32, 7).toString("base64")));

  it("opens the one invoice it was made for", () => {
    expect(verifyInvoiceLinkToken(createInvoiceLinkToken(BUSINESS, INVOICE))).toEqual({ businessId: BUSINESS, invoiceId: INVOICE });
  });

  it("refuses another business, another invoice, a later expiry and junk", () => {
    const token = createInvoiceLinkToken(BUSINESS, INVOICE);
    const [b, i, e, s] = token.split(".");
    for (const bad of [`${OTHER}.${i}.${e}.${s}`, `${b}.${OTHER}.${e}.${s}`, `${b}.${i}.${Number(e) + 1}.${s}`, `${b}.${i}.${e}.`, "", "a.b.c.d"]) {
      expect(verifyInvoiceLinkToken(bad)).toBeNull();
    }
  });

  it("stops working at its expiry, and under another key", () => {
    const token = createInvoiceLinkToken(BUSINESS, INVOICE, 0);
    const day = 24 * 60 * 60 * 1000;
    expect(verifyInvoiceLinkToken(token, (INVOICE_LINK_DAYS - 1) * day)).not.toBeNull();
    expect(verifyInvoiceLinkToken(token, (INVOICE_LINK_DAYS + 1) * day)).toBeNull();
    vi.stubEnv("API_KEY_ENCRYPTION_SECRET", Buffer.alloc(32, 8).toString("base64"));
    expect(verifyInvoiceLinkToken(token, 0)).toBeNull();
  });
});
