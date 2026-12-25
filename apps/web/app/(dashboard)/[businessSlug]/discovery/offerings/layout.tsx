import { moduleMetadata } from "@cofounderai/core/brand/identity";
import type { ReactNode } from "react";

/** BRAND-07: "Acquisition | WonderArk" in the browser tab. Absolute, with the template
 * re-declared: a plain title here would stop the root "%s | WonderArk" template from
 * reaching the pages below. Renders nothing of its own. */
export const generateMetadata = moduleMetadata("Acquisition");

export default function OfferingsLayout({ children }: { children: ReactNode }) {
  return children;
}
