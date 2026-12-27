"use client";

import Link from "@cofounderai/core/navigation/link";
import { useAppPathname } from "@cofounderai/core/shell/org-address-context";
import { Check, Settings } from "lucide-react";
import { cn } from "@cofounderai/core/lib/utils";
import { activeOfferingNav, buildOfferingNav } from "@cofounderai/core/lib/offering-nav";
import { useAutoPopulateProgress } from "./auto-populate-progress";

type StageId = "overview" | "icp" | "prospects" | "conversions";

/**
 * Progress-bar stepper, replacing the earlier single-row tab strips (co-founder-ai's
 * clip-path chevrons, then a flexbox tab strip with the label and a chevron side by
 * side). Both of those put a step's full label on one line next to its neighbors, so on
 * a narrow real phone -- where four labels plus padding genuinely don't fit one row --
 * the only options were clipping mid-word (ellipsis) or overlapping. Putting the label
 * *below* a small circular step indicator, instead of beside it, removes that ceiling
 * entirely: each step is its own flex:1 column, and a label that doesn't fit on one line
 * just wraps onto a second instead of losing letters -- the full word is always visible
 * regardless of viewport width.
 *
 * The connecting line between two steps is two plain (non-interactive, aria-hidden)
 * flex:1 divs on either side of the circle, filled solid once the step to their left has
 * been passed -- ordinary flex layout, no absolute positioning or negative margins, so
 * it can't reproduce the earlier overlap bugs either.
 */
export function ProductNav({
  basePath,
  completed,
  setupDone = true,
  counts = {},
}: {
  basePath: string;
  /** Real workflow progress (profile generated, ICP exists, prospects added) -- reached
   * stages get a checkmark and a tinted-primary circle instead of a numbered, neutral
   * one. Conversions has no completion concept, so it's omitted here and stays neutral
   * unless it's the current step. */
  completed?: Partial<Record<StageId, boolean>>;
  /** DISC-NAV-P0-02.1: described and its ideal customer approved. Until then the offering's
   * own address shows Setup, so the Search tab is not marked as the page in view. */
  setupDone?: boolean;
  /** DISC-NAV-P0-02.5: what waits on each tab: found prospects to approve on Search,
   * approved prospects that need the person on Prospects. */
  counts?: { search?: number; prospects?: number };
}) {
  const pathname = useAppPathname();
  const { activeStage } = useAutoPopulateProgress();
  const tabs: { id: StageId; href: string; label: string; hint: string }[] = [
    { id: "overview", href: basePath, label: "Overview", hint: "Say what you sell. AI can draft it from your website; you edit it." },
    // DISC-NAV-P0-01.3: "ICP" reads as "Ideal customer" wherever it is a label.
    { id: "icp", href: `${basePath}/icp`, label: "Ideal customer", hint: "Say who buys it. AI drafts a profile; approve it to start finding prospects." },
    { id: "prospects", href: `${basePath}/prospects`, label: "Prospects", hint: "Find businesses or channels that match, approve the ones you want, then reach them." },
    { id: "conversions", href: `${basePath}/conversions`, label: "Conversions", hint: "Mark a conversation Won when it closes; your customers show here." },
  ];

  const activeIndex = tabs.findIndex((tab) =>
    tab.href === basePath
      ? pathname === basePath
      : pathname === tab.href || pathname.startsWith(`${tab.href}/`),
  );

  /* DISC-NAV-P0-01.1: once an offering has a profile this is an ongoing workspace a
   * founder revisits out of order, not a checklist, so the numbered stepper below gives
   * way to a tab bar. It used to carry nine equal tabs; it now carries four -- Setup,
   * Find, Prospects, Results. DISC-NAV-P0-01.4: there is no second row; each tab's
   * page shows the tab's other pages as folded sections.
   * Every page keeps its path and stays reachable from its tab; the list itself lives in
   * core's lib/offering-nav.ts, which the sidebar and the route check read too. */
  if (completed?.overview) {
    const ongoingTabs = buildOfferingNav(basePath);
    const setupHref = `${basePath}/setup`;
    const onSetup = pathname === setupHref || pathname === `${basePath}/icp` || (!setupDone && pathname === basePath);
    const active = onSetup ? null : activeOfferingNav(ongoingTabs, pathname);

    return (
      <div className="flex flex-col gap-2">
        {/* DISC-NAV-P0-02.1: three tabs. DISC-NAV-P0-02.5: Search and Prospects each carry
            the count of what waits for the person there. */}
        <nav aria-label="Offering sections" className="grid w-full grid-cols-3 gap-1 rounded-lg border border-border bg-muted p-1">
          {ongoingTabs.map((tab) => {
            const isActive = tab.id === active?.tab.id;
            const waiting = tab.id === "search" ? (counts.search ?? 0) : tab.id === "prospects" ? (counts.prospects ?? 0) : 0;
            return (
              <Link
                key={tab.id}
                href={tab.href}
                // "page" only on the very page the tab lands on; on the tab's other pages
                // (opened at their own address) it marks the section.
                aria-current={isActive ? (pathname === tab.href ? "page" : "true") : undefined}
                className={cn(
                  "flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-medium transition-colors",
                  isActive ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {tab.label}
                {waiting > 0 ? (
                  <span className="min-w-5 rounded-full bg-primary px-1.5 text-center text-xs leading-5 text-primary-foreground tabular-nums">
                    {waiting}
                    <span className="sr-only"> waiting</span>
                  </span>
                ) : null}
              </Link>
            );
          })}
        </nav>
        {/* DISC-NAV-P0-01.8: one line saying what this tab is for; Setup sits beside it. */}
        <div className="flex items-baseline justify-between gap-3 px-1 text-sm">
          <p className="text-muted-foreground">{onSetup ? "Say what you sell and who buys it, then approve. AI drafts both from your website." : active?.tab.hint}</p>
          <Link
            href={setupHref}
            aria-current={onSetup ? "page" : undefined}
            className={cn("inline-flex shrink-0 items-center gap-1 font-medium hover:underline", onSetup ? "text-foreground" : "text-primary")}
          >
            <Settings className="size-3.5" aria-hidden="true" />
            Setup
          </Link>
        </div>
      </div>
    );
  }

  const activeHint = activeIndex >= 0 ? tabs[activeIndex]!.hint : null;
  return (
    <div className="flex flex-col gap-2">
      <nav
        aria-label="Product sections"
        className="flex w-full items-start rounded-2xl border border-border bg-card px-4 py-5 sm:px-6"
      >
        {tabs.map((tab, i) => {
          const isActive = i === activeIndex;
          const isCompleted = !isActive && Boolean(completed?.[tab.id]);
          const isPast = i < activeIndex;
          const isProcessing = tab.id === activeStage;

          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={isActive ? "page" : undefined}
              className="flex min-w-0 flex-1 flex-col items-center gap-2 rounded-md py-1 transition-opacity hover:opacity-80"
            >
              <div className="flex w-full items-center" aria-hidden="true">
                <div
                  className={cn(
                    "h-1 flex-1 rounded-full",
                    i === 0 ? "bg-transparent" : isPast || isCompleted ? "bg-primary" : "bg-muted",
                  )}
                />
                <span
                  className={cn(
                    "relative flex size-10 shrink-0 items-center justify-center rounded-full text-base font-semibold transition-colors",
                    isActive
                      ? "bg-primary text-primary-foreground ring-4 ring-primary/20"
                      : isCompleted
                        ? "bg-primary/20 text-primary"
                        : "bg-muted text-muted-foreground",
                  )}
                >
                  {isProcessing ? (
                    <span
                      aria-hidden="true"
                      className="absolute inset-0 animate-[spin_2.2s_linear_infinite] rounded-full border-2 border-transparent border-t-primary"
                    />
                  ) : null}
                  {i + 1}
                  {isCompleted ? (
                    <span className="absolute -right-1 -bottom-1 flex size-4 items-center justify-center rounded-full bg-primary text-primary-foreground ring-2 ring-card">
                      <Check className="size-2.5" />
                    </span>
                  ) : null}
                </span>
                <div
                  className={cn(
                    "h-1 flex-1 rounded-full",
                    i === tabs.length - 1 ? "bg-transparent" : isPast ? "bg-primary" : "bg-muted",
                  )}
                />
              </div>
              <span
                className={cn(
                  // `text-xs` (not `text-sm`) below `sm`: at the default size "Conversions"
                  // -- the longest label, and a single word with no space to wrap at --
                  // didn't fit this column's width on a phone, so `break-words` split it
                  // mid-word into "Conversion"/"s" on two lines instead of wrapping cleanly.
                  // The smaller size fits the whole word on one line at every width that
                  // matters; `break-words` stays on as a safety net for anything narrower.
                  "max-w-full text-center text-xs leading-tight font-medium break-words sm:text-sm",
                  isActive ? "text-foreground" : "text-muted-foreground",
                )}
              >
                {tab.label}
              </span>
            </Link>
          );
        })}
      </nav>
      {activeHint ? <p className="px-1 text-sm text-muted-foreground">{activeHint}</p> : null}
    </div>
  );
}
