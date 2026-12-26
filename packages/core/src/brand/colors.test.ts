/** BRAND-14: whatever colours are published, text stays readable; the built-in ones change nothing. */
import { describe, expect, it } from "vitest";
import { DEFAULT_BRAND } from "../lib/brand";
import { MIN_PRIMARY_CONTRAST, brandCss, contrast } from "./colors";

const value = (css: string, selector: string, name: string) =>
  css.split("}").find((rule) => rule.startsWith(selector))?.match(new RegExp(`${name}:(#[0-9a-f]{6})`, "i"))?.[1];

describe("brandCss", () => {
  it("adds nothing for the built-in colours, so the stylesheet alone decides", () => {
    expect(brandCss(DEFAULT_BRAND)).toBe("");
    expect(brandCss({ ...DEFAULT_BRAND, primaryColor: "#0067d9" })).toBe("");
  });

  it.each(["#7c3aed", "#b91c1c", "#166534", "#111111", "#0f766e"])("%s: readable in both themes", (primaryColor) => {
    const css = brandCss({ ...DEFAULT_BRAND, primaryColor });
    expect(value(css, ":root:root{", "--brand-blue-action")).toBe(primaryColor);
    expect(contrast(value(css, ":root:root{", "--accent-foreground")!, value(css, ":root:root{", "--accent")!)).toBeGreaterThanOrEqual(4.5);
    // Dark theme: the fill carries near-black text, and doubles as link text on a dark card.
    const dark = ":root:root.dark";
    expect(contrast(value(css, dark, "--primary")!, "#151d2e")).toBeGreaterThanOrEqual(MIN_PRIMARY_CONTRAST);
    expect(contrast(value(css, dark, "--accent-foreground")!, value(css, dark, "--accent")!)).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps the menu's quieter text readable on the chosen menu colour", () => {
    const css = brandCss({ ...DEFAULT_BRAND, secondaryColor: "#1e40af" });
    expect(value(css, ":root:root{", "--brand-navy")).toBe("#1e40af");
    expect(contrast(value(css, ":root:root{", "--sidebar-muted")!, "#1e40af")).toBeGreaterThanOrEqual(4.5);
  });
});
