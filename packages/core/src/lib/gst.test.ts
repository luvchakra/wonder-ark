import { describe, expect, it } from "vitest";
import { apportionTaxableValues, assertDiscountWithinSubtotal, roundCurrency } from "./gst";

describe("apportionTaxableValues (ARK-23)", () => {
  it("shares a discount and shipping across the lines by value", () => {
    expect(apportionTaxableValues([300, 200], 100, 0)).toEqual([240, 160]);
    expect(apportionTaxableValues([300, 200], 100, 20)).toEqual([252, 168]);
    expect(apportionTaxableValues([300, 200], 0, 0)).toEqual([300, 200]);
  });

  it("always adds up to the paisa", () => {
    const values = apportionTaxableValues([33.33, 33.33, 33.34], 10, 0);
    expect(roundCurrency(values.reduce((a, b) => a + b, 0))).toBe(90);
  });

  it("still taxes shipping on free goods, and copes with no lines", () => {
    expect(apportionTaxableValues([0, 0], 0, 50)).toEqual([50, 0]);
    expect(apportionTaxableValues([], 0, 50)).toEqual([]);
  });

  it("refuses a discount bigger than the order, or a negative one", () => {
    expect(() => assertDiscountWithinSubtotal(100, 101, 0)).toThrow(/more than/);
    expect(() => assertDiscountWithinSubtotal(100, -1, 0)).toThrow(/negative/);
    expect(() => assertDiscountWithinSubtotal(100, 100, 0)).not.toThrow();
  });
});
