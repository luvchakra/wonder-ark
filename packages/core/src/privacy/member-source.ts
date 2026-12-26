/**
 * ARK-84: where a new member came from, following the spec shared by the WonderApps apps. Pure:
 * the browser uses it to decide (use-member-source.ts), the server to check what the browser sent
 * (member-source-record.ts). The same lists are check constraints on platform.member_sources.
 */
export const MEMBER_SOURCES = [
  "google", "search", "ai", "youtube", "instagram", "facebook", "linkedin", "whatsapp", "x",
  "reddit", "email", "wonderapps", "share", "other", "direct",
] as const;
export type MemberSourceCode = (typeof MEMBER_SOURCES)[number];

/** The public pages someone can arrive on, named without ids or tokens. */
export const MEMBER_LANDINGS = ["/", "/pricing", "/careers", "/signup", "/login", "/terms", "/privacy", "/invite", "other"] as const;
export type MemberLanding = (typeof MEMBER_LANDINGS)[number];

export type MemberSource = {
  source: MemberSourceCode;
  medium: string | null;
  campaign: string | null;
  landing: MemberLanding;
};

/** The same grouping wonderapps.biz uses for its own visits. First match wins. */
const SITES: [RegExp, MemberSourceCode][] = [
  [/(^|\.)(chatgpt|openai|claude|perplexity|copilot\.microsoft|gemini\.google)\./, "ai"],
  [/^mail\.|android\.gm$|(^|\.)outlook\./, "email"],
  [/(^|\.)google\.|googlequicksearchbox/, "google"],
  [/(^|\.)(bing|duckduckgo|yahoo|ecosia|yandex|baidu)\.|^search\.brave\./, "search"],
  [/(^|\.)(youtube\.com|youtu\.be)$/, "youtube"],
  [/(^|\.)instagram\.com$/, "instagram"],
  [/(^|\.)(facebook\.com|fb\.com)$/, "facebook"],
  [/(^|\.)(linkedin\.com|lnkd\.in)$/, "linkedin"],
  [/(^|\.)(whatsapp\.com|wa\.me)$/, "whatsapp"],
  [/(^|\.)(twitter\.com|x\.com|t\.co)$/, "x"],
  [/(^|\.)reddit\.com$/, "reddit"],
  [/(^|\.)wonderapps\.biz$/, "wonderapps"],
];

/** Sign-in and payment pages someone passes through; they say nothing about where from. */
const PASSED_THROUGH =
  /^accounts\.google\.|^(login\.microsoftonline|login\.live)\.com$|(^|\.)supabase\.co$|(^|\.)(razorpay|stripe)\.com$/;

const isSource = (value: unknown): value is MemberSourceCode => MEMBER_SOURCES.includes(value as MemberSourceCode);
const isLanding = (value: unknown): value is MemberLanding => MEMBER_LANDINGS.includes(value as MemberLanding);

/** A link tag, or null when it breaks the rules: only a-z 0-9 -, at most 40 characters. */
function tag(value: unknown): string | null {
  return typeof value === "string" && /^[a-z0-9-]{1,40}$/.test(value) ? value : null;
}

/** Someone's page address, reduced to one of MEMBER_LANDINGS. */
export function memberLanding(pathname: string): MemberLanding {
  const page = `/${pathname.split("/")[1] ?? ""}`;
  const exact = pathname === page || page === "/careers" || page === "/invite";
  return exact && isLanding(page) ? page : "other";
}

/** Pages where someone who isn't a member yet can start a visit. Everything else is behind sign-in. */
export function isArrivalPage(pathname: string): boolean {
  return memberLanding(pathname) !== "other" || pathname.startsWith("/p/") || pathname === "/forgot-password";
}

function hostOf(address: string): string {
  try {
    return new URL(address).hostname.toLowerCase();
  } catch {
    return "";
  }
}

function sourceFromHost(host: string, ownHosts: string[]): MemberSourceCode {
  const own = ownHosts.map((h) => h.toLowerCase().replace(/^www\./, ""));
  if (!host || own.some((h) => host === h || host.endsWith(`.${h}`)) || PASSED_THROUGH.test(host)) return "direct";
  return SITES.find(([pattern]) => pattern.test(host))?.[1] ?? "other";
}

/** The first page of a visit: a valid utm_source tag, then the site they came from, then direct. */
export function decideMemberSource(visit: { url: string; referrer: string; ownHosts: string[] }): MemberSource {
  const { pathname, searchParams } = new URL(visit.url);
  const tagged = tag(searchParams.get("utm_source"));
  // Instagram and Facebook add their own tags to links: "ig" or "fb", and link_in_bio for a profile link.
  const named = tagged === "ig" ? "instagram" : tagged === "fb" ? "facebook" : tagged;
  const tags =
    searchParams.get("utm_content") === "link_in_bio"
      ? { medium: "profile", campaign: "bio" }
      : { medium: tag(searchParams.get("utm_medium")), campaign: tag(searchParams.get("utm_campaign")) };
  if (!named) {
    const host = hostOf(visit.referrer);
    const source = sourceFromHost(host, visit.ownHosts);
    // Our own sites link here without tags. The advert is on wonderapps.biz itself.
    if (source === "wonderapps") {
      return { source, medium: /^(www\.)?wonderapps\.biz$/.test(host) ? "ad" : null, campaign: null, landing: memberLanding(pathname) };
    }
    return { source, ...tags, landing: memberLanding(pathname) };
  }
  return { source: isSource(named) ? named : "other", ...tags, landing: memberLanding(pathname) };
}

/** What a browser sent, checked again. Null when there is no usable source in it. */
export function parseMemberSource(raw: unknown): MemberSource | null {
  let value = raw;
  if (typeof raw === "string") {
    if (raw.length > 500) return null;
    try {
      value = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== "object") return null;
  const sent = value as Record<string, unknown>;
  if (!isSource(sent.source)) return null;
  return {
    source: sent.source,
    medium: tag(sent.medium),
    campaign: tag(sent.campaign),
    landing: isLanding(sent.landing) ? sent.landing : "other",
  };
}
