import { describe, expect, it } from "vitest";
import { LAUNCH_FEATURES, LAUNCH_FEATURE_KEYS, isHiddenHref, launchFeatureForPath, visibleNavGroups } from "./launch-features";

/** PLATFORM-P1-16.1 -- which addresses belong to a launch feature, and what a menu keeps. */
const ALL = [...LAUNCH_FEATURE_KEYS];
const key = (href: string) => launchFeatureForPath(href)?.key ?? null;

describe("launchFeatureForPath", () => {
  it("matches a feature's page, everything under it, and ignores the query", () => {
    expect(key("/acme/crm/reviews")).toBe("crm_reviews");
    expect(key("/acme/finance/budget/2026?x=1#y")).toBe("finance_planning");
    expect(key("/acme/discovery/offerings/p1/watchlist")).toBe("discovery_opportunities");
  });

  it("matches renamed and older addresses", () => {
    expect(key("/dashboard/businesses/b1/gst/einvoicing")).toBe("finance_einvoicing");
    expect(key("/acme/gst/evidence")).toBe("finance_evidence");
  });

  it("matches whole segments only", () => {
    expect(key("/acme/crm/reviews-old")).toBeNull();
    expect(key("/acme/discovery/offerings/p1/prospects/discover")).toBeNull();
  });

  it("leaves account, platform and external addresses alone", () => {
    for (const href of ["/", "/dashboard", "/dashboard/settings", "/platform/feature-flags", "https://example.com/crm/reviews"]) {
      expect(key(href)).toBeNull();
    }
  });

  it("keeps a post opened from Acquisition editable while the rest of Marketing is hidden", () => {
    expect(key("/acme/discovery/marketing/content/11111111-1111-4111-8111-111111111111")).toBeNull();
    expect(key("/acme/discovery/marketing/content")).toBe("discovery_marketing");
    expect(key("/acme/discovery/marketing/content/new")).toBe("discovery_marketing");
  });

  it("never covers the pages a business starts with", () => {
    for (const path of [
      "discovery/dashboard", "discovery/offerings", "discovery/offerings/p1/prospects", "discovery/offerings/p1/campaigns",
      "crm", "crm/conversations", "crm/leads", "crm/whatsapp", "inventory/products", "inventory/purchase-orders", "service/jobs",
      "finance/dashboard", "finance/invoices", "finance/filing", "finance/backfill", "finance/exceptions", "finance/reports", "business", "billing/plans",
    ]) {
      expect(isHiddenHref(`/acme/${path}`, ALL), path).toBe(false);
    }
  });

  it("has one entry per key", () => {
    expect(new Set(ALL).size).toBe(LAUNCH_FEATURES.length);
  });
});

describe("visibleNavGroups", () => {
  const nav = [
    { items: [{ slug: "" }, { slug: "leads" }] },
    { heading: "Insights", items: [{ slug: "analytics" }, { slug: "conversations" }, { slug: "reviews" }] },
    { heading: "Setup", items: [{ slug: "channels" }, { slug: "whatsapp" }, { slug: "routing-rules" }] },
  ];

  it("changes nothing when nothing is hidden", () => {
    expect(visibleNavGroups("/crm", nav, [])).toEqual(nav);
  });

  it("drops hidden pages, and moves a fold's only page left to the everyday ones", () => {
    expect(visibleNavGroups("/crm", nav, ALL)).toEqual([
      { items: [{ slug: "" }, { slug: "leads" }, { slug: "conversations" }] },
      { heading: "Setup", items: [{ slug: "channels" }, { slug: "whatsapp" }] },
    ]);
  });
});
