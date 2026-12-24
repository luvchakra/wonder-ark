import { createClient } from "../db/server";
import { publish } from "../events/mutations";
import { drainSoon } from "../events/drain-soon";
import type { Payment, PaymentAllocation, PaymentMethod, VoidedAllocation } from "./types";

function coreClient() {
  return createClient({ schema: "core" });
}

const UNIQUE_VIOLATION = "23505";

function isDuplicate(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === UNIQUE_VIOLATION;
}

/** `id` makes a retry safe: a caller that generates it once per payment and resends the
 * same one after a double-click or a lost response gets the payment already recorded,
 * never a second one. Reusing it for a payment with different details is refused. */
export async function recordPayment(input: {
  id?: string;
  businessId: string;
  partyId: string;
  method: PaymentMethod;
  amount: number;
  reference?: string | null;
  paymentDate?: string;
  notes?: string | null;
}): Promise<Payment> {
  const supabase = await coreClient();
  const { data, error } = await supabase
    .from("payments")
    .insert({
      id: input.id,
      business_id: input.businessId,
      party_id: input.partyId,
      method: input.method,
      amount: input.amount,
      reference: input.reference ?? null,
      payment_date: input.paymentDate ?? undefined,
      notes: input.notes ?? null,
    })
    .select()
    .single();
  if (error && input.id && isDuplicate(error)) {
    const { data: existing, error: lookupError } = await supabase
      .from("payments")
      .select("*")
      .eq("business_id", input.businessId)
      .eq("id", input.id)
      .maybeSingle();
    if (lookupError) throw lookupError;
    if (
      existing &&
      !existing.voided_at &&
      existing.party_id === input.partyId &&
      existing.method === input.method &&
      Number(existing.amount) === input.amount
    ) {
      return existing;
    }
    if (existing) throw new Error("This payment was already recorded with different details. Cancel and start again.");
  }
  if (error) throw error;
  return data;
}

/** core.payment_allocations' own trigger (D-7) rejects an allocation that would push
 * the payment's total allocated amount past what it's actually worth -- this just
 * surfaces that as a normal thrown error, same as every other constraint violation.
 *
 * Publishes `payment.allocated` (ADR-5 mechanism 3) so an accounting module can post the
 * settlement to its ledger. Published on *allocation* rather than on `recordPayment`
 * deliberately: `core.payments` has no direction column, so a bare payment row cannot say
 * whether money came in or went out -- it is the document the payment is applied to that
 * settles that, and a payment split across three invoices is three settlements, each of
 * which the consumer needs to see separately.
 *
 * `requiredModule: 'gst'` so a business without an accounting licence parks the event
 * rather than failing it permanently, and `core.replay_parked_events()` replays the
 * backlog the moment they buy one -- the same guarantee `document.issued` already gets.
 *
 * `id` makes a retry safe, as on `recordPayment`. A retry publishes again on purpose: the
 * first attempt may have stopped between the two writes, and Finance posts once per
 * allocation however many times it hears about it.
 */
export async function allocatePayment(input: {
  id?: string;
  businessId: string;
  paymentId: string;
  documentId: string;
  amount: number;
}): Promise<PaymentAllocation> {
  const supabase = await coreClient();
  const { data: created, error } = await supabase
    .from("payment_allocations")
    .insert({
      id: input.id,
      business_id: input.businessId,
      payment_id: input.paymentId,
      document_id: input.documentId,
      amount: input.amount,
    })
    .select()
    .single();
  let data = created;
  if (error && input.id && isDuplicate(error)) {
    const { data: existing, error: lookupError } = await supabase
      .from("payment_allocations")
      .select("*")
      .eq("business_id", input.businessId)
      .eq("id", input.id)
      .eq("payment_id", input.paymentId)
      .eq("document_id", input.documentId)
      .maybeSingle();
    if (lookupError) throw lookupError;
    if (!existing || Number(existing.amount) !== input.amount) throw error;
    data = existing;
  } else if (error) {
    throw error;
  }

  await publish({
    businessId: input.businessId,
    type: "payment.allocated",
    payload: {
      allocationId: data.id,
      paymentId: input.paymentId,
      documentId: input.documentId,
      amount: input.amount,
    },
    requiredModule: "gst",
  });

  return data;
}

/**
 * SEC-7: voids a recorded payment -- the only way to undo one, since payments and their
 * allocations can't be edited or deleted (`20261002090000_core_payments_void_only.sql`).
 *
 * Everything is decided and done by `core.void_payment()` in one transaction: the
 * `payments.void` permission, maker-checker (whoever recorded it can't void it unless
 * they're an owner/admin), the reason, releasing its allocations so the documents it
 * settled are owed again, the audit entry, and the `payment.voided` event Finance reverses
 * its settlement entries from. Runs as the signed-in user so those checks apply to them.
 *
 * Returns what the payment had settled, so the caller can refresh any status it keeps on
 * those documents (e.g. an invoice marked paid).
 */
export async function voidPayment(input: {
  businessId: string;
  paymentId: string;
  reason: string;
}): Promise<VoidedAllocation[]> {
  const reason = input.reason.trim();
  if (reason.length < 5) throw new Error("Give a reason for voiding this payment (at least 5 characters).");
  const supabase = await coreClient();
  const { data: payment, error: lookupError } = await supabase
    .from("payments")
    .select("id")
    .eq("business_id", input.businessId)
    .eq("id", input.paymentId)
    .maybeSingle();
  if (lookupError) throw lookupError;
  if (!payment) throw new Error("Payment not found.");

  const { data, error } = await supabase.rpc("void_payment", { p_payment_id: input.paymentId, p_reason: reason });
  if (error) throw error;
  drainSoon(input.businessId);
  return ((data ?? []) as VoidedAllocation[]).map((a) => ({ ...a, amount: Number(a.amount) }));
}
