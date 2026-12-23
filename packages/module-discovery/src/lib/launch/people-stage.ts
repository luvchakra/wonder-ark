import type { AudienceLeadWithReferrals } from "../audience/types";

/**
 * DISC-LAUNCH-P0-02.1: where an offering sold to consumers is on the way from a website
 * address to people signing up, worked out from its own rows like `launchStage`. Pure, and
 * safe for client components to import.
 *
 *   customer  no ideal user yet: draft it (AI)
 *   confirm   the person checks it; confirming opens the sign-up page
 *   write     the posts to share are not written yet (AI)
 *   share     the link and the posts to share, and who joined
 */
export type PeopleStage = "customer" | "confirm" | "write" | "share";

export type PeopleFacts = {
  hasIdealUser: boolean;
  approved: boolean;
  /** The sign-up page exists and is on. */
  pageOpen: boolean;
  posts: number;
};

export function peopleStage(facts: PeopleFacts): PeopleStage {
  if (!facts.hasIdealUser) return "customer";
  if (!facts.approved || !facts.pageOpen) return "confirm";
  return facts.posts > 0 ? "share" : "write";
}

export const PEOPLE_STEPS = ["Website", "Customer", "Posts", "Share"] as const;

export function peopleStepIndex(stage: PeopleStage): number {
  return { customer: 0, confirm: 1, write: 2, share: 3 }[stage];
}

/** The posts the person shares themselves, in the order shown. */
export const POST_PLATFORMS = ["whatsapp", "instagram", "facebook"] as const;
export type PostPlatform = (typeof POST_PLATFORMS)[number];
export const POST_PLATFORM_LABEL: Record<PostPlatform, string> = { whatsapp: "WhatsApp", instagram: "Instagram", facebook: "Facebook" };

/** The utm_source of a place's own link. Short, and says nothing about the place. */
export const placeSource = (prospectId: string): string => `place-${prospectId.slice(0, 8)}`;

/** The sign-up page's address, marked with where it is shared, so each sign-up says which
 * post or place it came from. */
export function trackedLink(pageUrl: string, source: string): string {
  return `${pageUrl}?utm_source=${encodeURIComponent(source)}`;
}

/** What is copied: the post, then the link code adds. */
export const withLink = (body: string, link: string): string => `${body.trim()}\n\n${link}`;

export type SignupCounts = { total: number; throughFriends: number; lastWeek: number; bySource: Map<string, number> };

/** Who joined by themselves (not imported or added by hand), and where they came from. */
export function signupCounts(leads: Pick<AudienceLeadWithReferrals, "source" | "referrer_lead_id" | "utm" | "created_at">[], now: Date = new Date()): SignupCounts {
  const joined = leads.filter((lead) => lead.source === "waitlist");
  const weekAgo = now.getTime() - 7 * 86_400_000;
  const bySource = new Map<string, number>();
  for (const lead of joined) {
    const source = lead.utm?.source;
    if (source) bySource.set(source, (bySource.get(source) ?? 0) + 1);
  }
  return {
    total: joined.length,
    throughFriends: joined.filter((lead) => lead.referrer_lead_id).length,
    lastWeek: joined.filter((lead) => new Date(lead.created_at).getTime() >= weekAgo).length,
    bySource,
  };
}

/** One line for the sign-up page from the profile's description: whole sentences while they
 * fit, else cut at a word. The person edits it before the page opens. */
export function signupLineFrom(description: string | null | undefined, max = 200): string {
  const text = (description ?? "").replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  const head = text.slice(0, max);
  const sentence = head.match(/^.*[.!?](?=\s|$)/)?.[0];
  return sentence ?? `${head.slice(0, max - 3).replace(/\s+\S*$/, "")}...`;
}
