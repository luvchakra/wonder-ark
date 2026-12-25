import { beforeEach, describe, expect, it, vi } from "vitest";

const updateParty = vi.hoisted(() => vi.fn());
const addAddress = vi.hoisted(() => vi.fn());
const upsertTaxIdentity = vi.hoisted(() => vi.fn());
const requirePermission = vi.hoisted(() => vi.fn());
const found = vi.hoisted(() => ({ party: { id: "p" } as { id: string } | null }));

vi.mock("@cofounderai/core/licensing/queries", () => ({ requireModule: vi.fn() }));
vi.mock("@cofounderai/core/rbac/require-permission", () => ({ requirePermission }));
vi.mock("@cofounderai/core/parties/mutations", () => ({ updateParty }));
vi.mock("@cofounderai/core/addresses/mutations", () => ({ addAddress, upsertTaxIdentity }));
vi.mock("@cofounderai/core/addresses/queries", () => ({
  getPrimaryAddress: async () => ({ formatted: "Old road" }),
  getTaxIdentity: async () => ({ gstin: null, state: "Karnataka", gst_registration_type: "composition" }),
}));
vi.mock("@cofounderai/core/db/server", () => {
  const c: Record<string, unknown> = {};
  for (const m of ["from", "select", "eq"]) c[m] = () => c;
  c.maybeSingle = async () => ({ data: found.party, error: null });
  return { createClient: async () => c };
});

import { updateFsmCustomer } from "./mutations";

/** F-8: the customer details a Service invoice needs, editable without Inventory (ADR-10). */
describe("updateFsmCustomer", () => {
  beforeEach(() => {
    for (const mock of [updateParty, addAddress, upsertTaxIdentity, requirePermission]) mock.mockReset();
    found.party = { id: "p" };
  });

  it("saves changed invoice details and keeps the registration type", async () => {
    await updateFsmCustomer("b", "p", { name: "A", billingAddress: "New road", state: "Maharashtra", gstin: "27aapfu0939f1zv" });
    expect(upsertTaxIdentity).toHaveBeenCalledWith({
      businessId: "b", partyId: "p", gstin: "27AAPFU0939F1ZV", state: "Maharashtra", gstRegistrationType: "composition",
    });
    expect(addAddress).toHaveBeenCalledWith(expect.objectContaining({ kind: "billing", isPrimary: true, formatted: "New road" }));
  });

  it("writes nothing that didn't change", async () => {
    await updateFsmCustomer("b", "p", { name: "A", billingAddress: "Old road", state: "Karnataka", gstin: null });
    expect(upsertTaxIdentity).not.toHaveBeenCalled();
    expect(addAddress).not.toHaveBeenCalled();
  });

  it("refuses a blank name and saves nothing (ARK-10)", async () => {
    await expect(updateFsmCustomer("b", "p", { name: "  ", state: "Goa" })).rejects.toThrow("name is required");
    expect(updateParty).not.toHaveBeenCalled();
    expect(upsertTaxIdentity).not.toHaveBeenCalled();
  });

  it("refuses a bad GSTIN, a state that contradicts it, another business's customer and no permission", async () => {
    await expect(updateFsmCustomer("b", "p", { gstin: "27AAPFU0939F1ZX" })).rejects.toThrow("GSTIN");
    await expect(updateFsmCustomer("b", "p", { gstin: "27AAPFU0939F1ZV", state: "Goa" })).rejects.toThrow("state");
    found.party = null;
    await expect(updateFsmCustomer("b", "p", { name: "A" })).rejects.toThrow("not found");
    requirePermission.mockRejectedValueOnce(new Error("no permission"));
    await expect(updateFsmCustomer("b", "p", { name: "A" })).rejects.toThrow("no permission");
    expect(updateParty).not.toHaveBeenCalled();
  });
});
