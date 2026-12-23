/**
 * PLATFORM-NAV-P0-03.1 — the Discovery menu in the sidebar: four plain links, no folds.
 *
 *   Overview · Acquisition · Marketing · Funding
 *
 * It replaced a tree of two links and four folding sections (DISC-NAV-01..05) that listed
 * every offering and every page of Marketing, Acquisition and Funding: up to
 * 26 rows plus one per offering. Each of those pages already shows its own tabs across
 * the top (the offering's four tabs, Marketing's and Funding's section tabs), so the
 * sidebar repeated them. Now a section is one link that opens its first page, and the
 * tabs on the page do the rest. No route moved.
 *
 * What left the menu:
 *  - Business: it describes the business, not Discovery, so it is a row of its own above
 *    the modules (`businessNavLink`, PLATFORM-NAV-P0-03.2). Its page lists the offerings.
 *  - Business Offerings: the Business page lists them, and an offering's own pages carry
 *    a switcher, so the sidebar no longer repeats the list.
 *
 * Pure and framework-free so the active-state rules can be tested without rendering the
 * rail. Lives in core because the shell renders it and core cannot import a module.
 */

export interface DiscoveryNavLink {
  id: "overview" | "customer-acquisition" | "marketing" | "funding";
  label: string;
  href: string;
  icon: string;
  active: boolean;
}

function under(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** The offering id in a `/<business>/discovery/offerings/<id>/...` path, else null. */
export function offeringIdFromPath(base: string, pathname: string | null): string | null {
  const offeringsRoot = `${base}/discovery/offerings`;
  const path = pathname ?? "";
  if (!path.startsWith(`${offeringsRoot}/`)) return null;
  // DISC-LAUNCH-P0-01.1: the guided flow is at `offerings/start/<id>`.
  const [first, second] = path.slice(offeringsRoot.length + 1).split("/");
  return (first === "start" ? second : first) || null;
}

/** The Business page: the business's own details and its offerings. */
export function businessNavLink(base: string, pathname: string | null): { href: string; active: boolean } {
  const href = `${base}/business`;
  return { href, active: (pathname ?? "") === href };
}

/**
 * PLATFORM-NAV-P0-03.3 (owner, 2026-11-29): Acquisition opens the business's offerings,
 * for the person to choose one; it no longer jumps into the offering last worked in.
 * DISC-LAUNCH-P0-01.1: with no offering yet it opens the same page, which starts from a
 * website address. Exactly one link is active on any Discovery page.
 */
export function buildDiscoveryNav(
  base: string,
  pathname: string | null,
): DiscoveryNavLink[] {
  const path = pathname ?? "";
  const overviewHref = `${base}/discovery/dashboard`;
  const offeringsRoot = `${base}/discovery/offerings`;
  const marketingRoot = `${base}/discovery/marketing`;
  const fundingRoot = `${base}/discovery/funding`;

  return [
    { id: "overview", label: "Overview", href: overviewHref, icon: "LayoutDashboard", active: path === overviewHref },
    {
      id: "customer-acquisition",
      label: "Acquisition",
      href: offeringsRoot,
      icon: "Users",
      active: under(path, offeringsRoot),
    },
    { id: "marketing", label: "Marketing", href: marketingRoot, icon: "Radio", active: under(path, marketingRoot) },
    { id: "funding", label: "Funding", href: fundingRoot, icon: "Landmark", active: under(path, fundingRoot) },
  ];
}
