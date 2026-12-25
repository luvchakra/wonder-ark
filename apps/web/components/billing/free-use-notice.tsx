import { PartyPopper } from "lucide-react";
import { FREE_USE_DETAIL, FREE_USE_TITLE, PLANS_PUBLISHED } from "@cofounderai/core/billing/free-period";

/** PLATFORM-P1-20.1: the free-use notice on signed-in pages. Nothing once plans are published. */
export function FreeUseNotice() {
  if (PLANS_PUBLISHED) return null;
  return (
    <div role="note" aria-label="Free use" className="flex gap-3 rounded-xl border border-primary/30 bg-primary/5 p-4 text-sm print:hidden">
      <PartyPopper className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
      <div>
        <p className="font-medium">{FREE_USE_TITLE}</p>
        <p className="mt-0.5 text-muted-foreground">{FREE_USE_DETAIL}</p>
      </div>
    </div>
  );
}
