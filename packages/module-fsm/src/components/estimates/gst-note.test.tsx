import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Estimate, PublicEstimateView as View } from "../../lib/estimates/types";
import { EstimateBuilder } from "./estimate-builder";
import { PublicEstimateView } from "./public-estimate-view";

const estimate = { id: "e", number: null, status: "sent", subtotal: 1000, cgst_amount: 0, sgst_amount: 0, igst_amount: 0, total_amount: 1000 } as Estimate;
const none = async () => {};

/** ARK-30: neither staff nor the customer sees a total without its GST and isn't told. */
describe("an estimate without its GST", () => {
  it("tells staff why", () => {
    const html = renderToStaticMarkup(
      <EstimateBuilder estimate={estimate} lines={[]} items={[]} jobChargeTypes={[]} canEdit gstNote="This total doesn’t include GST." addLineAction={none} updateLineAction={none} deleteLineAction={none} reorderAction={none} />,
    );
    expect(html).toContain("This total doesn’t include GST.");
  });

  it.each([true, false])("tells the customer only when it applies (%s)", (gstNotIncluded) => {
    const view: View = { businessName: "Co", businessWebsite: null, partyName: "Asha", estimate, lines: [], gstNotIncluded };
    const html = renderToStaticMarkup(<PublicEstimateView view={view} approveAction={async () => ({ jobId: "j" })} declineAction={none} />);
    expect(html.includes("GST isn&#x27;t included") || html.includes("GST isn't included")).toBe(gstNotIncluded);
  });
});
