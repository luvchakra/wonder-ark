import { describe, expect, it } from "vitest";
import { createFakeSupabase } from "@cofounderai/core/test-support/fake-supabase";
import { estimateGstNote } from "./gst-note";
import type { EstimateLine } from "./types";

/** ARK-30: an estimate whose GST couldn't be worked out says so. */
const line = { quantity: 1, unit_price: 1000, tax_rate: 18, taxable: true } as EstimateLine;
const estimate = { party_id: "p", status: "draft", cgst_amount: 0, sgst_amount: 0, igst_amount: 0 };

function note(over: { seller?: string | null; buyer?: string | null; type?: string; estimate?: Partial<typeof estimate>; line?: Partial<EstimateLine> } = {}) {
  const { seller = "Kerala", buyer = "Kerala", type = "regular" } = over;
  const core = createFakeSupabase({
    query: (call) => {
      if (call.table === "business_settings") return { data: { state: seller, gst_registration_type: type }, error: null };
      if (call.table === "tax_identities") return { data: { state: buyer }, error: null };
      return { data: null, error: null };
    },
  });
  return estimateGstNote(core, "b", { ...estimate, ...over.estimate }, [{ ...line, ...over.line }]);
}

describe("estimateGstNote", () => {
  it("names the state that is missing", async () => {
    expect(await note({ seller: null })).toMatch(/doesn't include GST.*your business's state/);
    expect(await note({ buyer: null })).toMatch(/doesn't include GST.*the customer's state/);
  });
  it("still says so when the state was filled in after the estimate was priced", async () => {
    expect(await note()).toContain("when you send the estimate");
    expect(await note({ estimate: { status: "approved" } })).toContain("on the invoice");
  });
  it("says nothing when GST is in the total or none is due", async () => {
    expect(await note({ estimate: { igst_amount: 180 } })).toBeNull();
    expect(await note({ seller: null, line: { taxable: false } })).toBeNull();
    expect(await note({ seller: null, line: { tax_rate: 0 } })).toBeNull();
    expect(await note({ seller: null, type: "unregistered" })).toBeNull();
  });
});
