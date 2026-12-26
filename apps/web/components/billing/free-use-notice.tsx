import { FREE_USE_LINE, PLANS_PUBLISHED } from "@cofounderai/core/billing/free-period";

/** PLATFORM-P1-20.1: the free-use line, small print at the very bottom of a signed-in page.
 * Nothing once plans are published. */
export function FreeUseNotice() {
  if (PLANS_PUBLISHED) return null;
  return (
    <p role="note" aria-label="Free use" className="mt-auto pt-4 text-center text-xs text-muted-foreground print:hidden">
      {FREE_USE_LINE}
    </p>
  );
}
