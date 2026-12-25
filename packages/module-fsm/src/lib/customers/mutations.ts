import { requireModule } from "@cofounderai/core/licensing/queries";
import { requirePermission } from "@cofounderai/core/rbac/require-permission";
import { createClient as createCoreClient } from "@cofounderai/core/db/server";
import { updateParty } from "@cofounderai/core/parties/mutations";
import { addAddress, upsertTaxIdentity } from "@cofounderai/core/addresses/mutations";
import { getPrimaryAddress, getTaxIdentity } from "@cofounderai/core/addresses/queries";
import { isValidGstin, stateCodeFromGstin, stateCodeFromName } from "@cofounderai/core/lib/gst";
import type { FsmCustomerPatch } from "./types";

/** Edits the underlying `core.parties` row directly (mechanism 1, 00-MASTER-PLAN.md §6)
 * -- the same row inventory's own customer screen edits through its `customers` compat
 * view. Reuses `customers.edit` (core_permissions migration) rather than inventing an
 * fsm-specific key: `core.has_permission()` checks it purely against the caller's role
 * grant, with no module-licensing join, so granting it doesn't require Inventory to be
 * licensed on this business -- see that migration's own `role_permissions` seed (assigned
 * to `sales_manager`/`accountant`, both business-wide roles, not inventory-specific
 * ones). Keeps this screen's own doc'd "read-only, editing is inventory's job" stance
 * true only when inventory *is* licensed too; an FSM-only business now has its own way to
 * fix a customer's email/phone without a hard cross-module dependency (ADR-10). */
export async function updateFsmCustomer(
  businessId: string,
  partyId: string,
  patch: FsmCustomerPatch,
): Promise<void> {
  await requireModule(businessId, "fsm");
  await requirePermission(businessId, "customers.edit");

  if (patch.name !== undefined && !patch.name.trim()) throw new Error("A name is required.");
  const gstin = patch.gstin?.trim().toUpperCase() || null;
  const state = patch.state?.trim() || null;
  if (gstin && !isValidGstin(gstin)) throw new Error("That GSTIN doesn't look valid. Check the 15 characters and try again.");
  if (gstin && state && stateCodeFromName(state) !== stateCodeFromGstin(gstin)) {
    throw new Error("The state doesn't match the GSTIN, whose first two digits are its state code.");
  }

  const core = await createCoreClient({ schema: "core" });
  const { data: party, error } = await core.from("parties").select("id").eq("id", partyId).eq("business_id", businessId).maybeSingle();
  if (error) throw error;
  if (!party) throw new Error("Customer not found.");

  const { name, email, phone } = patch;
  await updateParty(businessId, partyId, { name, email, phone });

  if ("gstin" in patch || "state" in patch) {
    const current = await getTaxIdentity(partyId);
    if ((current?.gstin ?? null) !== gstin || (current?.state ?? null) !== state) {
      await upsertTaxIdentity({ businessId, partyId, gstin, state, gstRegistrationType: current?.gst_registration_type });
    }
  }
  if ("billingAddress" in patch) {
    const formatted = patch.billingAddress?.trim() || null;
    const current = await getPrimaryAddress(partyId, "billing");
    if ((current?.formatted ?? null) !== formatted) {
      await addAddress({ businessId, partyId, kind: "billing", isPrimary: true, formatted, state });
    }
  }
}
