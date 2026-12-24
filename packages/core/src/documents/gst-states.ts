import { resolveStateCode } from "../lib/gst";

// Untyped like every other `.from(table)` caller against these schemas (Database = any).
type CoreClient = any;

export type GstStates = {
  registrationType: string;
  sellerStateCode: string | null;
  buyerStateCode: string | null;
};

/** The two states a sale's GST split is worked out from, for every module that raises one.
 * The customer's billing address stands in when their tax details carry no state, as
 * Inventory's own customer list already does. */
export async function loadGstStates(core: CoreClient, businessId: string, partyId: string): Promise<GstStates> {
  const [settingsRes, taxRes, addressRes] = await Promise.all([
    core.from("business_settings").select("gstin, state, gst_registration_type").eq("business_id", businessId).maybeSingle(),
    core.from("tax_identities").select("gstin, state").eq("business_id", businessId).eq("party_id", partyId).maybeSingle(),
    core
      .from("addresses")
      .select("state")
      .eq("business_id", businessId)
      .eq("party_id", partyId)
      .eq("kind", "billing")
      .eq("is_primary", true)
      .limit(1)
      .maybeSingle(),
  ]);
  for (const res of [settingsRes, taxRes, addressRes]) if (res.error) throw res.error;
  return {
    registrationType: settingsRes.data?.gst_registration_type ?? "regular",
    sellerStateCode: resolveStateCode(settingsRes.data?.state, settingsRes.data?.gstin),
    buyerStateCode: resolveStateCode(taxRes.data?.state, taxRes.data?.gstin) ?? resolveStateCode(addressRes.data?.state, null),
  };
}

export type GstChargeLine = { quantity: number | string; unit_price: number | string; tax_rate: number | string; taxable: boolean };

/** A charge GST is due on. */
export function isGstCharge(line: GstChargeLine): boolean {
  return line.taxable && Number(line.tax_rate) > 0 && Number(line.quantity) * Number(line.unit_price) > 0;
}

/**
 * ARK-30: why an invoice can't be issued yet, or null when it can. With a state missing the
 * split between CGST + SGST and IGST is unknown, so its GST works out as zero; the invoice
 * must not go out like that. An unregistered or composition business charges no GST, so it
 * is never stopped.
 */
export function missingGstStateReason(states: GstStates, lines: GstChargeLine[]): string | null {
  if (states.registrationType !== "regular" || !lines.some(isGstCharge)) return null;
  if (!states.sellerStateCode) {
    return "GST can't be worked out because your business's state isn't set. Add it in Finance, under GST profile, or choose Unregistered there if you don't charge GST.";
  }
  if (!states.buyerStateCode) {
    return "GST can't be worked out because the customer's state isn't set. Add it to the customer, then try again.";
  }
  return null;
}
