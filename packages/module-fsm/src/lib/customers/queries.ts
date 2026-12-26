import { allRows, allRowsIn } from "@cofounderai/core/db/read-all";
import { cache } from "react";
import { createClient } from "../../db/server";
import { createClient as createCoreClient } from "@cofounderai/core/db/server";
import type { FsmCustomer } from "./types";

function coreClient() {
  return createCoreClient({ schema: "core" });
}

/** `/fsm/customers` (PRD §5) -- every `core.parties` row holding the `customer` role
 * for this business, with each one's own open job/opportunity counts (the "module-
 * appropriate columns" the PRD's own route description asks for, distinct from
 * inventory's sales-figure columns on the same underlying rows). Same "no PostgREST
 * embed, join in JS" pattern as every other list query in this module -- `party_roles`
 * has no embed target back onto `parties`. */
export const listFsmCustomers = cache(async (businessId: string): Promise<FsmCustomer[]> => {
  const core = await coreClient();
  const { data: roles, error: rolesError } = await allRows(() => core
    .from("party_roles")
    .select("party_id")
    .eq("business_id", businessId)
    .eq("role", "customer"));
  if (rolesError) throw rolesError;
  if (roles.length === 0) return [];

  const partyIds = roles.map((r) => r.party_id);
  const { data: parties, error: partiesError } = await allRowsIn(partyIds, (batch) =>
    core.from("parties").select("id, name, email, phone, is_active, created_at").in("id", batch),
  );
  if (partiesError) throw partiesError;
  parties.sort((a, b) => a.name.localeCompare(b.name));

  const [taxRes, addressRes] = await Promise.all([
    allRowsIn(partyIds, (batch) => core.from("tax_identities").select("party_id, gstin, state").eq("business_id", businessId).in("party_id", batch), "party_id"),
    allRowsIn(partyIds, (batch) => core
      .from("addresses")
      .select("party_id, formatted")
      .eq("business_id", businessId)
      .eq("kind", "billing")
      .eq("is_primary", true)
      .in("party_id", batch)),
  ]);
  if (taxRes.error) throw taxRes.error;
  if (addressRes.error) throw addressRes.error;
  const taxByParty = new Map(taxRes.data.map((t) => [t.party_id, t]));
  const addressByParty = new Map(addressRes.data.map((a) => [a.party_id, a.formatted]));

  const fsm = await createClient();
  const [jobCounts, opportunityCounts] = await Promise.all([
    allRowsIn(partyIds, (batch) => fsm.from("jobs").select("party_id").eq("business_id", businessId).in("party_id", batch).not("status", "in", "(completed,cancelled)")),
    allRowsIn(partyIds, (batch) => fsm.from("opportunities").select("party_id").eq("business_id", businessId).in("party_id", batch).not("status", "in", "(won,lost)")),
  ]);
  if (jobCounts.error) throw jobCounts.error;
  if (opportunityCounts.error) throw opportunityCounts.error;

  const jobCountByParty = new Map<string, number>();
  for (const row of jobCounts.data) jobCountByParty.set(row.party_id, (jobCountByParty.get(row.party_id) ?? 0) + 1);
  const opportunityCountByParty = new Map<string, number>();
  for (const row of opportunityCounts.data) opportunityCountByParty.set(row.party_id, (opportunityCountByParty.get(row.party_id) ?? 0) + 1);

  return parties.map((p) => ({
    ...p,
    billing_address: addressByParty.get(p.id) ?? null,
    state: taxByParty.get(p.id)?.state ?? null,
    gstin: taxByParty.get(p.id)?.gstin ?? null,
    open_job_count: jobCountByParty.get(p.id) ?? 0,
    open_opportunity_count: opportunityCountByParty.get(p.id) ?? 0,
  }));
});
