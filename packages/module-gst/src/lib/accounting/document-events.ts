import type { FinanceEvent, FinanceEventType, SourceModule } from "./events";
import type { AccountRoleKey } from "./types";

/**
 * Reading a `core.documents` row as a financial event.
 *
 * Finance never imports another module's internals (ADR-10): an invoice raised by
 * Service and one raised by Inventory are both just rows in `core.documents`, which is
 * cross-module shared data Finance may read directly (ADR-5, mechanism 1). This file is
 * the translation between that canonical row and the event vocabulary the posting rules
 * speak.
 */
export interface PostableDocument {
  id: string;
  doc_type: string;
  /** Module-specific fields with no place on the shared table — carries the value account
   * a hand-entered bill was posted against. */
  source_ref?: Record<string, unknown> | null;
  source_module: string;
  party_id: string | null;
  doc_date: string;
  status: string;
  subtotal: number;
  discount_amount: number;
  shipping_amount: number;
  cgst_amount: number;
  sgst_amount: number;
  igst_amount: number;
  total_amount: number;
}

/** Document types that have an accounting consequence, and the event each one is.
 * Anything else (an estimate, a sales order, a purchase order) is a commitment, not a
 * transaction: no money has moved and no revenue has been earned. A sales return is left out
 * too (ARK-24): approving one always issues a credit note, which is what reverses the sale, so
 * posting both would reverse it twice. */
const EVENT_BY_DOC_TYPE: Record<string, FinanceEventType> = {
  invoice: "invoice.finalized",
  credit_note: "credit_note.created",
  debit_note: "debit_note.created",
  supplier_bill: "supplier_bill.created",
  // A supplier's credit note reverses a bill the way a credit note reverses an invoice.
  supplier_credit: "inventory.returned",
};

/** The single source of truth for "which document types have an accounting consequence" --
 * `listUnpostedDocuments` (dashboard-queries.ts) and the FIN-2 backfill scan both need
 * this same set to decide what to scan `core.documents` for, and duplicating it as its own
 * literal list is exactly how it drifted out of sync with this one before: the dashboard's
 * own list was missing `supplier_bill`/`supplier_credit` entirely, so a bill that failed
 * to post never showed up as unposted anywhere. */
export const POSTABLE_DOC_TYPES: string[] = Object.keys(EVENT_BY_DOC_TYPE);

/**
 * Statuses of a document that isn't a transaction, as a PostgREST list for
 * `.not("status", "in", NOT_ISSUED_STATUSES)` (ARK-25): the rule the ledger, the GST registers
 * and every return share. A voided invoice is not one of them. It was issued, and the credit
 * note that voided it is what takes it back out.
 */
export const NOT_ISSUED_STATUSES = "(draft,cancelled)";

/** Documents on the buying side. They take no revenue account — see `revenueRoleOf`. */
const PURCHASE_DOC_TYPES = new Set(["supplier_bill", "supplier_credit"]);

const SOURCE_MODULES = new Set<SourceModule>(["service", "inventory", "crm", "discovery", "finance"]);

/** `core.documents.source_module` carries whichever module wrote the row; the event
 * vocabulary uses "service" where the package is named "fsm". */
function sourceModuleOf(document: PostableDocument): SourceModule {
  const raw = document.source_module === "fsm" ? "service" : document.source_module;
  // A module this file doesn't know is still a real document; treating it as Finance's
  // own keeps it postable rather than dropping it.
  return SOURCE_MODULES.has(raw as SourceModule) ? (raw as SourceModule) : "finance";
}

/**
 * Which revenue account the value side belongs to.
 *
 * Inventory sells goods, Service sells work — posting both to one undifferentiated
 * "sales" account would make gross margin unreadable, which is the number a founder
 * actually looks at. A business that wants them merged re-points both roles at the same
 * account in its own mappings; the default keeps them apart.
 */
function revenueRoleOf(document: PostableDocument): AccountRoleKey | undefined {
  // A purchase has no revenue side, and saying it does is not a cosmetic error: the
  // posting rule for a supplier bill puts `valueAccountRole` on the DEBIT side, so
  // handing it a revenue role would debit revenue with the cost of the bill — turning
  // every purchase into negative income. It gets `undefined` and the rule falls back to
  // inventory, which is what a bill is actually buying.
  if (PURCHASE_DOC_TYPES.has(document.doc_type)) return undefined;
  return sourceModuleOf(document) === "inventory" ? "product_revenue" : "service_revenue";
}

/**
 * The taxable value: what the customer is charged before tax.
 *
 * Shipping is part of the consideration for the supply under GST and is charged at the
 * supply's own rate, so it belongs in the taxable value rather than sitting outside it.
 * A discount reduces it. `core.documents`' own trigger computes the tax on exactly this
 * basis, so deriving it any other way here would put the entry out of balance against
 * the document it came from.
 */
export function taxableValueOf(
  document: { subtotal: unknown; discount_amount: unknown; shipping_amount: unknown },
): number {
  const value =
    Number(document.subtotal ?? 0) -
    Number(document.discount_amount ?? 0) +
    Number(document.shipping_amount ?? 0);
  return Math.round(value * 100) / 100;
}

/**
 * Builds the event for a document, or returns null when the document has no accounting
 * consequence — a draft, or a type that is a commitment rather than a transaction.
 *
 * Returning null rather than throwing matters: most documents in a business are not
 * postable, and that is a normal fact about them, not an error.
 */
export function financeEventFromDocument(
  document: PostableDocument,
  options: { sourceEventId?: string | null; occurredAt?: string } = {},
): FinanceEvent | null {
  const type = EVENT_BY_DOC_TYPE[document.doc_type];
  if (!type) return null;
  // A draft is not yet a financial fact; it is issued (or its module's equivalent) that
  // makes it one.
  if (document.status === "draft" || document.status === "cancelled") return null;

  const total = Math.round(Number(document.total_amount ?? 0) * 100) / 100;
  if (total === 0 && taxableValueOf(document) === 0) return null;

  return {
    type,
    businessId: "",
    sourceModule: sourceModuleOf(document),
    sourceEntityType: document.doc_type,
    sourceEntityId: document.id,
    sourceDocumentId: document.id,
    sourceEventId: options.sourceEventId ?? null,
    occurredAt: options.occurredAt ?? `${document.doc_date}T00:00:00Z`,
    taxableValue: taxableValueOf(document),
    tax: {
      cgst: Number(document.cgst_amount ?? 0),
      sgst: Number(document.sgst_amount ?? 0),
      igst: Number(document.igst_amount ?? 0),
    },
    total,
    partyId: document.party_id,
    valueAccountRole: revenueRoleOf(document),
    // A hand-entered bill records the exact account its value belongs to; documents from
    // other modules carry none and fall back to the role.
    valueAccountId: chosenValueAccountId(document.source_ref),
  };
}

/**
 * What the goods on a document cost (ARK-32), or null when the document doesn't say. Inventory
 * records it on the invoice when it is generated, and on the credit note of an approved return
 * for what went back on the shelf. Service records it when an invoice is issued, and on the
 * credit note that voids it.
 */
export function costOfGoodsOf(document: Pick<PostableDocument, "source_ref">): number | null {
  const recorded = document.source_ref?.cost_of_goods;
  return typeof recorded === "number" && Number.isFinite(recorded) ? recorded : null;
}

/** The account a person picked when entering a bill by hand, from `source_ref`. */
function chosenValueAccountId(sourceRef: Record<string, unknown> | null | undefined): string | null {
  const candidate = sourceRef?.value_account_id;
  return typeof candidate === "string" ? candidate : null;
}

export interface AllocatedPayment {
  allocationId: string;
  amount: number;
  paymentDate: string;
  method: string | null;
  reference: string | null;
  partyId: string | null;
  /** The document the payment was applied to — which is what says whether money came in
   * or went out. */
  docType: string;
  documentId: string;
}

/** Documents whose settlement is money coming *in*. Everything else this module posts
 * against is a purchase, so settling it is money going out. */
const RECEIPT_DOC_TYPES = new Set(["invoice", "debit_note"]);

/** Documents a settlement can be posted against at all. A payment applied to an estimate
 * is an advance against work not yet billed — real, but it is not settling a receivable,
 * and posting it as one would credit a debt that was never raised. */
const SETTLEABLE_DOC_TYPES = new Set([
  "invoice",
  "debit_note",
  "purchase_order",
  "supplier_bill",
]);

/** Which settlement account a payment method maps to. Cash is the only one that isn't
 * the bank; a cheque or a card settlement still lands in a bank account, just later. */
function settlementRoleFor(method: string | null): "bank" | "cash" {
  return method === "cash" ? "cash" : "bank";
}

/**
 * Builds the event for one payment allocation, or returns null when there is nothing to
 * post.
 *
 * `core.payments` has no direction column, so the direction comes from the document the
 * payment was applied to: settling an invoice is money in, settling a purchase order is
 * money out. A payment split across three invoices is three allocations and three
 * settlements, each with its own identity — which is also what makes a redelivery of one
 * of them idempotent without affecting the others.
 */
export function financeEventFromAllocation(
  allocation: AllocatedPayment,
  options: { sourceEventId?: string | null } = {},
): FinanceEvent | null {
  if (!SETTLEABLE_DOC_TYPES.has(allocation.docType)) return null;
  const amount = Math.round(Number(allocation.amount ?? 0) * 100) / 100;
  if (amount <= 0) return null;

  const isReceipt = RECEIPT_DOC_TYPES.has(allocation.docType);
  return {
    type: isReceipt ? "payment.received" : "supplier_bill.paid",
    businessId: "",
    sourceModule: "finance",
    sourceEntityType: "payment_allocation",
    sourceEntityId: allocation.allocationId,
    sourceDocumentId: allocation.documentId,
    sourceEventId: options.sourceEventId ?? null,
    occurredAt: `${allocation.paymentDate}T00:00:00Z`,
    total: amount,
    partyId: allocation.partyId,
    settlementAccountRole: settlementRoleFor(allocation.method),
  };
}
