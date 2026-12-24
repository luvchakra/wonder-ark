/**
 * PLATFORM-P1-16.1 ("Launch lean"): the finished-or-nearly-finished features that a new
 * business does not need on day one. Each is hidden from every business until a superadmin
 * turns it on at /platform/feature-flags, for everyone or for named businesses first.
 *
 * Hidden means: no menu row, tab, tile or alert that leads to it, and its address answers
 * "isn't available yet". Nothing is deleted and nothing recorded by it is changed. It is a
 * presentation control, not a security boundary: licences, roles and RLS are unchanged.
 *
 * On or off is a `platform.feature_flags` row with the same key (`featureKey`), read through
 * `platform.is_feature_enabled_for_business()`. No row means off, so a feature listed here is
 * hidden the moment it ships, with no migration to run.
 *
 * Pure and client-safe: the sidebar, the proxy and the server pages all read this list.
 */

export type LaunchFeatureKey =
  | "discovery_marketing"
  | "discovery_funding"
  | "discovery_automation"
  | "discovery_opportunities"
  | "crm_reviews"
  | "crm_recovery"
  | "crm_analytics"
  | "crm_exceptions"
  | "crm_routing_rules"
  | "inventory_transfers"
  | "module_audit_logs"
  | "finance_einvoicing"
  | "finance_gst_tools"
  | "finance_planning"
  | "finance_evidence"
  | "finance_operational_reports"
  | "business_api_keys"
  | "business_environments";

export interface LaunchFeature {
  key: LaunchFeatureKey;
  name: string;
  /** Where it lives, as the business sees it. */
  area: "Discovery" | "CRM" | "Inventory" | "Finance" | "Account";
  /** One line for the superadmin: why it waits, or what must be true before turning it on. */
  waitsFor: string;
  /** Paths below the business (`/<slug>/…`), each covering everything under it; `*` is one
   * segment. Empty when the feature is part of a page rather than a page of its own. */
  paths: readonly string[];
  /** Paths under `paths` that stay open because a visible feature needs them. */
  except?: readonly RegExp[];
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

export const LAUNCH_FEATURES: readonly LaunchFeature[] = [
  {
    key: "discovery_marketing",
    name: "Marketing",
    area: "Discovery",
    waitsFor: "Overlaps with Acquisition, and it plans posts but can't publish them to any channel.",
    paths: ["discovery/marketing"],
    // Acquisition's consumer flow (DISC-LAUNCH-P0-02.1) opens its posts in this editor.
    except: [new RegExp(`^discovery/marketing/content/${UUID}$`, "i")],
  },
  {
    key: "discovery_funding",
    name: "Funding",
    area: "Discovery",
    waitsFor: "Only for founders raising money, not for running a business day to day.",
    paths: ["discovery/funding"],
  },
  {
    key: "discovery_automation",
    name: "Automatic discovery and run history",
    area: "Discovery",
    waitsFor: "Its repeat schedules are saved but don't run yet.",
    paths: ["discovery/offerings/*/discovery", "discovery/offerings/*/history"],
  },
  {
    key: "discovery_opportunities",
    name: "Opportunities and watchlist",
    area: "Discovery",
    waitsFor: "A second way to rank prospects. Useful once there are many of them.",
    paths: ["discovery/offerings/*/opportunities", "discovery/offerings/*/watchlist"],
  },
  {
    key: "crm_reviews",
    name: "Google reviews",
    area: "CRM",
    waitsFor: "Each business must connect a Google Business Profile.",
    paths: ["crm/reviews"],
  },
  {
    key: "crm_recovery",
    name: "Lost business and reactivation",
    area: "CRM",
    waitsFor: "Needs months of conversations and customers. Unanswered messages already show in Conversations.",
    paths: ["crm/lost-business", "crm/reactivation"],
  },
  {
    key: "crm_analytics",
    name: "CRM analytics",
    area: "CRM",
    waitsFor: "Needs at least a month of replies to say anything.",
    paths: ["crm/analytics"],
  },
  {
    key: "crm_exceptions",
    name: "CRM exceptions",
    area: "CRM",
    waitsFor: "Only for businesses using CRM and Service together, with parts and assessments.",
    paths: ["crm/exceptions"],
  },
  {
    key: "crm_routing_rules",
    name: "Routing rules",
    area: "CRM",
    waitsFor: "For teams sharing out incoming messages. Rules already saved keep working while hidden.",
    paths: ["crm/routing-rules"],
  },
  {
    key: "inventory_transfers",
    name: "Stock transfers",
    area: "Inventory",
    waitsFor: "Only for businesses with two or more warehouses.",
    paths: ["inventory/transfers"],
  },
  {
    key: "module_audit_logs",
    name: "Audit log pages",
    area: "Account",
    waitsFor: "For larger teams and auditors. Changes are still recorded while hidden.",
    paths: ["inventory/audit-log", "finance/audit-log"],
  },
  {
    key: "finance_einvoicing",
    name: "e-Invoicing and e-way bills",
    area: "Finance",
    waitsFor: "Each business needs its own GSP account, and it hasn't been tried with a live one.",
    paths: ["finance/einvoicing", "finance/eway-bill"],
  },
  {
    key: "finance_gst_tools",
    name: "Advanced GST tools",
    area: "Finance",
    waitsFor: "Filing readiness, GST ledger and GSTR-2B matching are accountant's tools. GST Filing stays on.",
    paths: ["finance/filing-readiness", "finance/gst-ledger", "finance/reconciliation"],
  },
  {
    key: "finance_planning",
    name: "Budget, recurring entries and dimensions",
    area: "Finance",
    waitsFor: "Needs settled books first. Recurring entries already set up keep posting while hidden.",
    paths: ["finance/budget", "finance/recurring", "finance/dimensions"],
  },
  {
    key: "finance_evidence",
    name: "Tax evidence",
    area: "Finance",
    waitsFor: "A file store for notices and challans, used after the first few returns.",
    paths: ["finance/evidence"],
  },
  {
    key: "finance_operational_reports",
    name: "Operational reports",
    area: "Finance",
    waitsFor: "Needs a few months of sales and purchases. Financial Reports stays on.",
    paths: ["finance/operational-reports"],
  },
  {
    key: "business_api_keys",
    name: "API keys",
    area: "Account",
    waitsFor: "For developers connecting other software. Keys already issued keep working while hidden.",
    paths: ["admin/api-keys"],
  },
  {
    key: "business_environments",
    name: "Extra environments",
    area: "Account",
    waitsFor: "Development, test and staging copies. Payment for them is still in test mode.",
    paths: [],
  },
];

export const LAUNCH_FEATURE_KEYS: readonly LaunchFeatureKey[] = LAUNCH_FEATURES.map((f) => f.key);

export function getLaunchFeature(key: string | null | undefined): LaunchFeature | undefined {
  return LAUNCH_FEATURES.find((f) => f.key === key);
}

/** Module URL segments that were renamed; links built the old way still circulate in-app. */
const RENAMED_SEGMENT: Record<string, string> = { gst: "finance", compliance: "finance", fsm: "service" };

/** The part of an in-app address below its business, for `/<slug>/…` and the older
 * `/dashboard/businesses/<id>/…`. Null for account-level and external addresses. */
function pathBelowBusiness(href: string): string | null {
  const path = href.split(/[?#]/)[0] ?? "";
  if (!path.startsWith("/")) return null;
  const segments = path.split("/").filter(Boolean);
  const legacy = segments[0] === "dashboard" && segments[1] === "businesses";
  if (!legacy && (segments[0] === "dashboard" || segments[0] === "platform")) return null;
  const below = segments.slice(legacy ? 3 : 1);
  if (below.length === 0) return null;
  below[0] = RENAMED_SEGMENT[below[0]!] ?? below[0]!;
  return below.join("/");
}

function covers(pattern: string, path: string): boolean {
  const want = pattern.split("/");
  const have = path.split("/");
  return have.length >= want.length && want.every((segment, i) => segment === "*" || segment === have[i]);
}

/** The launch feature an in-app address belongs to, if any. */
export function launchFeatureForPath(href: string): LaunchFeature | null {
  const path = pathBelowBusiness(href);
  if (!path) return null;
  return (
    LAUNCH_FEATURES.find(
      (f) => f.paths.some((pattern) => covers(pattern, path)) && !(f.except ?? []).some((open) => open.test(path)),
    ) ?? null
  );
}

/** Whether a link leads to a feature that is hidden for the business. */
export function isHiddenHref(href: string, hidden: readonly string[]): boolean {
  const feature = launchFeatureForPath(href);
  return feature !== null && hidden.includes(feature.key);
}

/** A module's menu without its hidden pages. A named group left with a single page joins the
 * everyday pages above it: a fold around one link is only an extra click. */
export function visibleNavGroups<Item extends { slug: string }>(
  routePrefix: string,
  groups: readonly { heading?: string; items: Item[] }[],
  hidden: readonly string[],
): { heading?: string; items: Item[] }[] {
  const everyday: Item[] = [];
  const named: { heading?: string; items: Item[] }[] = [];
  for (const group of groups) {
    const items = group.items.filter((item) => !isHiddenHref(`/business${routePrefix}/${item.slug}`, hidden));
    const shrunkToOne = items.length === 1 && group.items.length > 1;
    if (!group.heading || shrunkToOne) everyday.push(...items);
    else if (items.length > 0) named.push({ heading: group.heading, items });
  }
  return everyday.length > 0 ? [{ items: everyday }, ...named] : named;
}
