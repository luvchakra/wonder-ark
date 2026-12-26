import { allRows, allRowsIn } from "../db/read-all";
import { createClient } from "../db/server";
import type { DocumentAging, DocumentBalance, Payment, PaymentAllocation } from "./types";

function coreClient() {
  return createClient({ schema: "core" });
}

export async function listPaymentsForBusiness(businessId: string): Promise<Payment[]> {
  const supabase = await coreClient();
  const { data, error } = await allRows(() => supabase
    .from("payments")
    .select("*")
    .eq("business_id", businessId)
    .order("payment_date", { ascending: false }));
  if (error) throw error;
  return data;
}

export async function listAllocationsForPayment(paymentId: string): Promise<PaymentAllocation[]> {
  const supabase = await coreClient();
  const { data, error } = await allRows(() => supabase
    .from("payment_allocations")
    .select("*")
    .eq("payment_id", paymentId));
  if (error) throw error;
  return data;
}

/** A document's own payment history -- joined in JS from `payment_allocations` (the
 * per-document slice) to `payments` (the actual method/reference/notes), same
 * no-PostgREST-embed pattern every list query in this platform uses. Generic over any
 * `core.documents` id, so any module's invoice screen can show "who paid what, when"
 * without owning payment data itself. */
export async function listPaymentsForDocument(documentId: string): Promise<(Payment & { allocated_amount: number })[]> {
  const supabase = await coreClient();
  const { data: allocations, error: allocError } = await allRows(() => supabase
    .from("payment_allocations")
    .select("payment_id, amount")
    .eq("document_id", documentId));
  if (allocError) throw allocError;

  // SEC-7: a voided payment's allocations are released, so it no longer shows up through
  // `payment_allocations` -- it's found through the snapshot it keeps of what it settled,
  // and stays in the history marked voided rather than silently disappearing.
  const [{ data: payments, error: paymentsError }, { data: voided, error: voidedError }] = await Promise.all([
    allocations.length === 0
      ? Promise.resolve({ data: [] as Payment[], error: null })
      : allRowsIn(allocations.map((a) => a.payment_id), (batch) => supabase.from("payments").select("*").in("id", batch)),
    // A string, so PostgREST reads it as jsonb containment -- an array argument would be
    // sent as a Postgres array literal.
    allRows(() => supabase.from("payments").select("*").contains("voided_allocations", JSON.stringify([{ document_id: documentId }]))),
  ]);
  if (paymentsError) throw paymentsError;
  if (voidedError) throw voidedError;

  const allocatedByPaymentId = new Map(allocations.map((a) => [a.payment_id, Number(a.amount)]));
  return [
    ...(payments ?? []).map((p: Payment) => ({ ...p, allocated_amount: allocatedByPaymentId.get(p.id) ?? 0 })),
    ...(voided ?? []).map((p: Payment) => ({
      ...p,
      allocated_amount: (p.voided_allocations ?? [])
        .filter((a) => a.document_id === documentId)
        .reduce((sum, a) => sum + Number(a.amount), 0),
    })),
  ].sort((a, b) => b.payment_date.localeCompare(a.payment_date));
}

/** `client` is for a customer's own page, which has no session: pass the service-role client,
 * and only for a document its verified link already names. */
export async function getDocumentBalance(
  documentId: string,
  client?: Awaited<ReturnType<typeof coreClient>>,
): Promise<DocumentBalance | null> {
  const supabase = client ?? (await coreClient());
  const { data, error } = await supabase
    .from("document_balances")
    .select("*")
    .eq("document_id", documentId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

/** What is still owed on each of these documents, by document id. */
export async function getDocumentBalances(documentIds: string[]): Promise<Map<string, DocumentBalance>> {
  const supabase = await coreClient();
  const { data, error } = await allRowsIn(documentIds, (batch) => supabase.from("document_balances").select("*").in("document_id", batch), "document_id");
  if (error) throw error;
  return new Map((data as DocumentBalance[]).map((b) => [b.document_id, b]));
}

export async function listAgingForBusiness(businessId: string): Promise<DocumentAging[]> {
  const supabase = await coreClient();
  const { data, error } = await allRows(
    () => supabase.from("document_aging").select("*").eq("business_id", businessId).order("days_overdue", { ascending: false }),
    "document_id",
  );
  if (error) throw error;
  return data;
}

/** Same view, scoped to one party -- the Customer 360 panel's own "outstanding
 * balance/aging" section (docs/design/crm-module-design.md Part B, B1) reads this
 * directly rather than through any module's contract, since core.payments is
 * core-owned shared data every module (including apps/web's composition root) can
 * already read without going through a contract call. */
export async function listAgingForParty(businessId: string, partyId: string): Promise<DocumentAging[]> {
  const supabase = await coreClient();
  const { data, error } = await supabase
    .from("document_aging")
    .select("*")
    .eq("business_id", businessId)
    .eq("party_id", partyId)
    .order("days_overdue", { ascending: false });
  if (error) throw error;
  return data;
}
