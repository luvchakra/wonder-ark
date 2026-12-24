import { describe, expect, it } from "vitest";
import { createFakeSupabase, eqFilters } from "../test-support/fake-supabase";
import { loadGstStates, missingGstStateReason } from "./gst-states";

const line = { quantity: "2", unit_price: "500.00", tax_rate: "18.00", taxable: true };
const known = { registrationType: "regular", sellerStateCode: "29", buyerStateCode: "27" };

describe("ARK-30: an invoice that charges GST needs both states", () => {
  it("allows it once both are known", () => expect(missingGstStateReason(known, [line])).toBeNull());
  it("names the side that's missing", () => {
    expect(missingGstStateReason({ ...known, sellerStateCode: null }, [line])).toContain("your business's state");
    expect(missingGstStateReason({ ...known, buyerStateCode: null }, [line])).toContain("the customer's state");
  });
  it.each(["unregistered", "composition"])("never stops an %s business", (registrationType) => {
    expect(missingGstStateReason({ registrationType, sellerStateCode: null, buyerStateCode: null }, [line])).toBeNull();
  });
  it("doesn't need states when nothing on it carries GST", () => {
    const none = { ...known, sellerStateCode: null, buyerStateCode: null };
    expect(missingGstStateReason(none, [{ ...line, taxable: false }, { ...line, tax_rate: 0 }, { ...line, unit_price: 0 }])).toBeNull();
  });
});

describe("loadGstStates", () => {
  const load = (rows: Record<string, unknown>) => {
    const client = createFakeSupabase({ query: (c) => ({ data: rows[c.table] ?? null, error: null }) });
    return loadGstStates(client, "biz", "party").then((states) => ({ states, client }));
  };
  it("prefers the customer's tax details, then their billing address", async () => {
    const settings = { state: null, gstin: "29ABCDE1234F1Z5", gst_registration_type: "regular" };
    expect((await load({ business_settings: settings, tax_identities: { state: "Kerala" }, addresses: { state: "Goa" } })).states).toEqual({
      registrationType: "regular", sellerStateCode: "29", buyerStateCode: "32",
    });
    expect((await load({ business_settings: settings, addresses: { state: "Goa" } })).states.buyerStateCode).toBe("30");
  });
  it("reads only this business's rows", async () => {
    const { client } = await load({});
    for (const query of client.queries()) expect(eqFilters(query).business_id).toBe("biz");
  });
  it("fails rather than treating a failed read as a missing state", async () => {
    const client = createFakeSupabase({ query: () => ({ data: null, error: new Error("down") }) });
    await expect(loadGstStates(client, "biz", "party")).rejects.toThrow("down");
  });
});
