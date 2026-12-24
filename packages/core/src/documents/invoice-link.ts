import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto";

/**
 * SP-7: the link in an emailed Inventory invoice, which its customer opens without an account.
 * Signed rather than stored: Service's own links are rows in `fsm.portal_tokens`, a table only
 * a business with Service can write to (ADR-10), and one more table would hold nothing a
 * signature doesn't. It names one business and one invoice and stops working at its expiry.
 *
 * Keyed by an HKDF subkey of API_KEY_ENCRYPTION_SECRET, as `privacy/unsubscribe-token.ts` is;
 * the label keeps the two kinds of link, and the encryption key, independent of each other.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const INVOICE_LINK_DAYS = 90;

function sign(payload: string): string {
  const secret = process.env.API_KEY_ENCRYPTION_SECRET;
  if (!secret) throw new Error("Invoice links can't be signed: API_KEY_ENCRYPTION_SECRET is not configured.");
  const key = Buffer.from(hkdfSync("sha256", Buffer.from(secret, "base64"), Buffer.alloc(0), "cofounderai:invoice-link:v1", 32));
  return createHmac("sha256", key).update(payload).digest("base64url");
}

export function createInvoiceLinkToken(businessId: string, invoiceId: string, now = Date.now()): string {
  const expires = Math.floor(now / 1000) + INVOICE_LINK_DAYS * 24 * 60 * 60;
  const payload = `${businessId}.${invoiceId}.${expires}`;
  return `${payload}.${sign(payload)}`;
}

/** Null for anything malformed, tampered with, expired, or signed under another key. */
export function verifyInvoiceLinkToken(token: string, now = Date.now()): { businessId: string; invoiceId: string } | null {
  const parts = token.split(".");
  if (parts.length !== 4) return null;
  const [businessId, invoiceId, expires, signature] = parts as [string, string, string, string];
  if (!UUID_RE.test(businessId) || !UUID_RE.test(invoiceId) || !/^\d{1,12}$/.test(expires)) return null;
  const expected = Buffer.from(sign(`${businessId}.${invoiceId}.${expires}`));
  const provided = Buffer.from(signature);
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) return null;
  if (Number(expires) * 1000 < now) return null;
  return { businessId, invoiceId };
}
