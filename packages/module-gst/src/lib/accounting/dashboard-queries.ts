import { businessToday } from "@cofounderai/core/businesses/time-zone";
import { allRows, allRowsIn } from "@cofounderai/core/db/read-all";
import { createClient as createCoreClient } from "@cofounderai/core/db/server";
import { createClient } from "../../db/server";
import { listAccountRoles, listAccounts } from "./queries";
import { getAccountPeriodTotals } from "./report-queries";
import { profitAndLoss } from "./reports";
import { fiscalYearOf, monthlyPeriodsForFiscalYear } from "./periods";
import { NOT_ISSUED_STATUSES, POSTABLE_DOC_TYPES, costOfGoodsOf } from "./document-events";
import { getActivationSettings } from "../activation/queries";
import type { AccountRoleKey } from "./types";

export interface FinanceSnapshot {
  /** Bank plus cash — what the business can actually spend today. */
  cash: number;
  receivable: number;
  payable: number;
  /** Net GST position: collected on sales less recoverable on purchases. Positive means
   * owed to the tax authority. */
  gstPosition: number;
  profitThisMonth: number;
  profitYearToDate: number;
  /** False when the chart of accounts hasn't been set up, so the caller can say that
   * rather than showing a screen of confident zeroes. */
  hasAccounts: boolean;
}

function sumRoles(
  balanceByAccount: Map<string, number>,
  rolesByAccount: Map<string, AccountRoleKey[]>,
  roles: AccountRoleKey[],
): number {
  let total = 0;
  for (const [accountId, accountRoles] of rolesByAccount) {
    if (accountRoles.some((role) => roles.includes(role))) {
      total += balanceByAccount.get(accountId) ?? 0;
    }
  }
  return Math.round(total * 100) / 100;
}

/**
 * The four numbers a founder opens Finance to see, plus the trading result behind them.
 *
 * Read by posting role rather than by account number, so a business that renamed or
 * re-pointed its bank account still gets the right figure — the roles are what the
 * posting engine itself resolves, so this and the ledger can never disagree about which
 * account "the bank" is.
 */
export async function getFinanceSnapshot(businessId: string): Promise<FinanceSnapshot> {
  const { fiscalYearStartMonth } = await getActivationSettings(businessId);
  const today = await businessToday(businessId);
  const fiscalYear = fiscalYearOf(today, fiscalYearStartMonth);
  const year = monthlyPeriodsForFiscalYear(fiscalYear, fiscalYearStartMonth);
  const thisMonth = year.find((p) => p.startDate <= today && today <= p.endDate) ?? year[0]!;

  const [accounts, roles, monthTotals, yearTotals] = await Promise.all([
    listAccounts(businessId),
    listAccountRoles(businessId),
    getAccountPeriodTotals(businessId, thisMonth.startDate, thisMonth.endDate),
    getAccountPeriodTotals(businessId, year[0]!.startDate, thisMonth.endDate),
  ]);

  const balanceByAccount = new Map(accounts.map((a) => [a.id, a.balance]));

  return {
    cash: sumRoles(balanceByAccount, roles, ["bank", "cash"]),
    receivable: sumRoles(balanceByAccount, roles, ["accounts_receivable"]),
    payable: sumRoles(balanceByAccount, roles, ["accounts_payable"]),
    gstPosition:
      sumRoles(balanceByAccount, roles, ["gst_payable"]) - sumRoles(balanceByAccount, roles, ["input_gst"]),
    profitThisMonth: profitAndLoss(monthTotals).netProfit,
    profitYearToDate: profitAndLoss(yearTotals).netProfit,
    hasAccounts: accounts.length > 0,
  };
}

export interface UnpostedDocument {
  id: string;
  doc_type: string;
  number: string | null;
  doc_date: string;
  total_amount: number;
  source_module: string;
}

/**
 * Documents that should have reached the ledger and haven't.
 *
 * This exists because a posting refusal is otherwise invisible: a business whose chart of
 * accounts isn't set up sees its invoices simply not appear in the journal, with nothing
 * anywhere saying why. Automatic posting that silently does nothing is worse than no
 * automatic posting.
 *
 * Deliberately scoped to the most recent documents rather than the whole history, and
 * presented as such: this is a "something is wrong, here is what" prompt, not a report to
 * reconcile against. FIN-2's own backfill scan calls this with a much higher limit when it
 * needs the whole history instead.
 */
export async function listUnpostedDocuments(
  businessId: string,
  limit = 50,
): Promise<UnpostedDocument[]> {
  const { data, error } = await (await postableDocuments(businessId))().limit(limit);
  if (error) throw error;
  return withoutPosted(businessId, data ?? []);
}

/** The same check over every document of a period: "ready to file" can't rest on the latest 50. */
export async function listUnpostedDocumentsBetween(businessId: string, from: string, to: string): Promise<UnpostedDocument[]> {
  const documents = await postableDocuments(businessId);
  const { data, error } = await allRows(() => documents().gte("doc_date", from).lte("doc_date", to));
  if (error) throw error;
  return withoutPosted(businessId, data);
}

async function postableDocuments(businessId: string) {
  const core = await createCoreClient({ schema: "core" });
  return () =>
    core
      .from("documents")
      .select("id, doc_type, number, doc_date, total_amount, source_module, status, source_ref")
      .eq("business_id", businessId)
      .in("doc_type", POSTABLE_DOC_TYPES)
      .not("status", "in", NOT_ISSUED_STATUSES)
      .order("doc_date", { ascending: false });
}

async function withoutPosted(
  businessId: string,
  candidates: (UnpostedDocument & { status: string; source_ref: Record<string, unknown> | null })[],
): Promise<UnpostedDocument[]> {
  if (candidates.length === 0) return [];

  const gst = await createClient();
  const { data: posted, error: postedError } = await allRowsIn(candidates.map((d) => d.id), (batch) => gst
    .from("journal_entries")
    .select("source_document_id, posting_rule_key")
    .eq("business_id", businessId)
    // A draft is a posting that stopped part-way, not one that reached the ledger.
    .neq("status", "draft")
    .in("source_document_id", batch));
  if (postedError) throw postedError;

  const rows = (posted ?? []) as { source_document_id: string | null; posting_rule_key: string | null }[];
  const isCost = (row: { posting_rule_key: string | null }) => row.posting_rule_key?.startsWith("sale.cogs") ?? false;
  const postedIds = new Set(rows.filter((row) => !isCost(row)).map((row) => row.source_document_id));
  const costedIds = new Set(rows.filter(isCost).map((row) => row.source_document_id));
  // ARK-32: a stock sale posted without its cost overstates profit, so it isn't done either.
  return candidates
    .filter((doc) => !postedIds.has(doc.id) || ((costOfGoodsOf(doc) ?? 0) > 0 && !costedIds.has(doc.id)))
    .map(({ source_ref: _sourceRef, ...doc }) => doc);
}
