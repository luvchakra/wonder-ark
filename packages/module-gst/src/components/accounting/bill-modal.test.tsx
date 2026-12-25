import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BillModal } from "./bill-modal";

describe("BillModal (ARK-25)", () => {
  it("folds the HSN/SAC code and notes away but still sends them with the form", () => {
    const html = renderToStaticMarkup(<BillModal kind="bill" suppliers={[]} accounts={[]} action={async () => null} onClose={() => {}} />);
    expect(html).toContain("HSN/SAC code and notes");
    expect(html).toContain('name="hsn_code"');
    expect(html).toContain('name="notes"');
  });
});
