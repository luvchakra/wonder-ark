/**
 * DISC-LAUNCH-P0-01.1: where an offering is on the way from a website address to a running
 * campaign, worked out from its own rows every time. Nothing about the flow is stored, so
 * closing the page, going back or working on the offering's other pages never leaves it out
 * of step. Pure, and safe for client components to import.
 *
 *   read      no profile yet: read the website (AI)
 *   customer  no ideal customer yet: draft it (AI)
 *   confirm   the person checks both; confirming starts the search
 *   choose    the person picks which of the found companies to write to
 *   write     their emails are not written yet (AI)
 *   start     the person connects a mailbox, reads the real emails and presses Start
 *   running   a campaign was started; its results
 */
export type LaunchStage = "read" | "customer" | "confirm" | "choose" | "write" | "start" | "running";

export type LaunchFacts = {
  hasProfile: boolean;
  icpStatus: "draft" | "approved" | null;
  /** Companies the person approved that are still open. */
  approvedCompanies: number;
  /** The newest campaign. `audience` is how many it could write to now; draft only. */
  campaign: { status: "draft" | "active" | "paused" | "completed"; written: boolean; audience: number } | null;
};

export function launchStage(facts: LaunchFacts): LaunchStage {
  if (!facts.hasProfile) return "read";
  if (!facts.icpStatus) return "customer";
  if (facts.icpStatus !== "approved") return "confirm";
  const { campaign } = facts;
  if (!campaign) return facts.approvedCompanies > 0 ? "write" : "choose";
  if (campaign.status !== "draft") return "running";
  // A draft with nobody it may write to: nothing is worth writing until there is someone.
  if (campaign.audience === 0) return "choose";
  return campaign.written ? "start" : "write";
}

/** The four steps the page shows. */
export const LAUNCH_STEPS = ["Website", "Customer", "Companies", "Emails"] as const;

export function launchStepIndex(stage: LaunchStage): number {
  if (stage === "read" || stage === "customer") return 0;
  if (stage === "confirm") return 1;
  if (stage === "choose") return 2;
  return stage === "running" ? LAUNCH_STEPS.length : 3;
}

/** Whether an offering on the Acquisition list opens in this flow: its ideal customer isn't
 * approved yet, or its newest campaign is still a draft. Otherwise its own pages open. */
export function resumesInLaunch(input: { website: string | null; icpApproved: boolean; latestCampaign: string | null }): boolean {
  if (input.latestCampaign) return input.latestCampaign === "draft";
  return Boolean(input.website) && !input.icpApproved;
}

/**
 * A list the person may have edited in one line. Untouched, it is exactly what was stored
 * (an entry may hold a comma of its own). Edited, it is split on semicolons, or on commas
 * when there are none, with repeats dropped.
 */
export function editedList(raw: string, stored: string[]): string[] {
  if (raw.trim() === stored.join("; ").trim()) return stored;
  const seen = new Set<string>();
  return raw
    .split(/[;\n]/.test(raw) ? /[;\n]/ : /,/)
    .map((part) => part.replace(/\s+/g, " ").trim().slice(0, 200))
    .filter((part) => {
      const key = part.toLowerCase();
      if (!part || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 30);
}
