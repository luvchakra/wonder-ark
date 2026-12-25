import { brand } from "../lib/brand";

/** The palette (§3) as hex, for places CSS custom properties can't reach: email HTML, a
 * payment provider's hosted checkout, the root error page. The first three follow the
 * published brand (BRAND-14); the rest are neutral greys and never change. */
export function brandHex() {
  const { secondaryColor, primaryColor, accentColor } = brand();
  return {
    navy: secondaryColor,
    /** Fill for controls carrying white text. */
    blueAction: primaryColor,
    blue: accentColor,
    slate: "#64748B",
    dark: "#0F172A",
    white: "#FFFFFF",
  };
}
