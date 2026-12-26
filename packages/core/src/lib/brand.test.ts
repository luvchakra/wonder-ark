/** BRAND-14: the run-time brand. */
import { afterEach, describe, expect, it } from "vitest";
import { listFaq } from "../help/faq";
import { listGuides } from "../help/guides";
import { DEFAULT_BRAND, brand, brandName, brandScript, setBrand, withBrandName, wordmarkParts } from "./brand";

afterEach(() => setBrand(undefined));

describe("the run-time brand", () => {
  it("is the default until one is published, then the published one", () => {
    expect(brand()).toEqual(DEFAULT_BRAND);
    setBrand({ ...DEFAULT_BRAND, name: "Northwind" });
    expect(brandName()).toBe("Northwind");
  });

  it("puts the published name in written text, whole words only, taken literally", () => {
    setBrand({ ...DEFAULT_BRAND, name: "A$& Co" });
    expect(withBrandName("WonderArk's guide to WonderArk. wonderark_x")).toBe("A$& Co's guide to A$& Co. wonderark_x");
  });

  it("renames every guide and FAQ, even with quotes in the name", () => {
    setBrand({ ...DEFAULT_BRAND, name: 'North"wind' });
    expect(JSON.stringify([listGuides(), listFaq()])).not.toContain("WonderArk");
    expect(listFaq().some((entry) => entry.question.includes('North"wind'))).toBe(true);
  });

  it("hands the browser the same brand, and no published text can end the script", () => {
    const script = brandScript({ ...DEFAULT_BRAND, name: "</script><img onerror=x>" });
    expect(script).not.toContain("<");
    new Function(script)();
    expect(brandName()).toBe("</script><img onerror=x>");
  });

  it("splits a joined name for its two colours and leaves any other whole", () => {
    expect(wordmarkParts("WonderArk")).toEqual(["Wonder", "Ark"]);
    expect(wordmarkParts("Blue Harbor")).toEqual(["Blue ", "Harbor"]);
    expect(wordmarkParts("Northwind")).toEqual(["Northwind", ""]);
    expect(wordmarkParts("WonderArk1")).toEqual(["WonderArk1", ""]);
  });
});
