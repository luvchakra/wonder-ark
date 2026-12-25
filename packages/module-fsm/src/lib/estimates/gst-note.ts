import { isGstCharge, loadGstStates, missingGstStateReason } from "@cofounderai/core/documents/gst-states";
import type { Estimate, EstimateLine } from "./types";

/**
 * ARK-30: why an estimate's total has no GST in it although its charges are taxable, or null
 * when nothing is missing. Read from the stored amounts, not only from today's states: an
 * estimate priced before a state was filled in keeps its zero GST until it is worked out again.
 */
export async function estimateGstNote(
  core: Parameters<typeof loadGstStates>[0],
  businessId: string,
  estimate: Pick<Estimate, "party_id" | "status" | "cgst_amount" | "sgst_amount" | "igst_amount">,
  lines: EstimateLine[],
): Promise<string | null> {
  if (estimate.cgst_amount + estimate.sgst_amount + estimate.igst_amount > 0 || !lines.some(isGstCharge)) return null;
  const states = await loadGstStates(core, businessId, estimate.party_id);
  if (states.registrationType !== "regular") return null;
  const missing = missingGstStateReason(states, lines);
  if (missing) return `This total doesn't include GST. ${missing}`;
  return estimate.status === "approved" || estimate.status === "declined"
    ? "This total doesn't include GST. It will be added on the invoice."
    : "This total doesn't include GST yet. It will be added when you send the estimate.";
}
