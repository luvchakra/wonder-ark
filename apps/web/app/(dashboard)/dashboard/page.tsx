import Link from "@cofounderai/core/navigation/link";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { getCurrentAccount } from "@cofounderai/module-discovery/lib/tenancy/queries";
import {
  getAccountUsageAndProspects,
  getAccountWorkspaceEntries,
} from "@cofounderai/module-discovery/lib/dashboard/queries";
import { computeConversionFunnel } from "@cofounderai/module-discovery/lib/prospects/pipeline";
import {
  buildIndustryBreakdown,
  buildOutcomeBreakdown,
  buildProspectTrend,
  buildStatusBreakdown,
  computeAvgFitScore,
  computeWinRate,
} from "@cofounderai/module-discovery/lib/dashboard/aggregate";
import { creditsUsedPercent } from "@cofounderai/module-discovery/lib/usage/format";
import { FREE_TIER_MONTHLY_COST_LIMIT_USD } from "@cofounderai/module-discovery/lib/usage/limits";
import { ConversionFunnelPanel } from "@cofounderai/module-discovery/components/prospects/conversion-funnel-panel";
import { ProspectTrendChart } from "@cofounderai/module-discovery/components/dashboard/prospect-trend-chart";
import { BreakdownBars } from "@cofounderai/core/ui/breakdown-bars";
import { isFeatureHidden } from "@cofounderai/core/entitlements/launch-features";
import { listLicensesForBusiness } from "@cofounderai/core/licensing/queries";
import type { License } from "@cofounderai/core/licensing/types";
import { ModuleIcon } from "@cofounderai/core/shell/module-icon";
import { moduleRegistry, type ModuleKey } from "@cofounderai/module-registry";
import { Button } from "@cofounderai/core/ui/button";
import { Label } from "@cofounderai/core/ui/label";
import { NativeSelect } from "@cofounderai/core/ui/native-select";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@cofounderai/core/ui/card";
import { StatCard } from "@cofounderai/core/ui/stat-card";
import { Badge } from "@cofounderai/core/ui/badge";
import { formatDate } from "@cofounderai/core/lib/format";
import { AlertTriangle, ArrowRight, ArrowUpRight, BadgeCheck, CreditCard, Gauge, Settings2 } from "lucide-react";
import { FreeUseNotice } from "@/components/billing/free-use-notice";
import { DownloadPdfButton } from "@/components/dashboard/download-pdf-button";
import { getOpenJobsCount } from "@cofounderai/module-fsm/lib/dashboard/queries";
import { listLowStockAlerts } from "@cofounderai/module-inventory/contract/index";
import { getOpenTicketsCount } from "@cofounderai/module-crm/lib/dashboard/queries";
import { getEinvoicesThisMonthCount } from "@cofounderai/module-gst/lib/dashboard/queries";
import { listUnpostedDocuments } from "@cofounderai/module-gst/lib/accounting/dashboard-queries";
import { getGstProfile } from "@cofounderai/module-gst/lib/profile/queries";

/** S-5: the platform dashboard's module-contributed widget row -- one card per licensed
 * non-discovery module (discovery gets its own dedicated KPI section above, unchanged;
 * this row is what "assembled from module-contributed widgets via the registry" adds).
 * Lives here, not in `packages/core`, because rendering it means importing each
 * module's own dashboard query directly -- `apps/web` is the composition root exempt
 * from the module-to-module contract-only restriction, same reasoning
 * `components/gst/gst-document-panel.tsx` (S-2) already established. A module with zero
 * licensed businesses on this account contributes nothing at all -- ADR-10's own
 * degraded mode, not an error or a placeholder card. */
async function computeModuleWidgets(
  businesses: { id: string; slug: string }[],
): Promise<{ widgets: { key: ModuleKey; label: string; icon: string; value: number; detail: string; href?: string }[]; licensesByBusiness: License[][] }> {
  if (businesses.length === 0) return { widgets: [], licensesByBusiness: [] };
  const businessIds = businesses.map((b) => b.id);

  const licensesByBusiness = await Promise.all(businessIds.map((id) => listLicensesForBusiness(id)));
  const licensedBusinessesByModule = new Map<string, { id: string; slug: string }[]>();
  licensesByBusiness.forEach((licenses, i) => {
    for (const license of licenses) {
      if (license.status !== "active" && license.status !== "grace") continue;
      const list = licensedBusinessesByModule.get(license.module_key) ?? [];
      list.push(businesses[i]!);
      licensedBusinessesByModule.set(license.module_key, list);
    }
  });

  // A widget only gets a click-through when exactly one business holds that module's
  // license -- the count itself is already summed across every licensed business, so
  // with more than one there's no single "right page" to land on (rule 7: a link has to
  // actually go somewhere meaningful, not just exist for its own sake).
  const soleSlug = (list: { id: string; slug: string }[] | undefined) => (list?.length === 1 ? list[0]!.slug : undefined);

  const widgets: { key: ModuleKey; label: string; icon: string; value: number; detail: string; href?: string }[] = [];

  // The four module counts are independent of one another, so they're one round of
  // parallel queries rather than four in a row; the widgets still list in module order.
  const fsmBusinesses = licensedBusinessesByModule.get("fsm") ?? [];
  const inventoryBusinesses = licensedBusinessesByModule.get("inventory") ?? [];
  const crmBusinesses = licensedBusinessesByModule.get("crm") ?? [];
  const gstBusinesses = licensedBusinessesByModule.get("gst") ?? [];
  // PLATFORM-P1-16.1: Finance's card counts e-invoices where a business has them switched on,
  // otherwise the documents still waiting to reach the books.
  const showEinvoices = (await Promise.all(gstBusinesses.map((b) => isFeatureHidden("finance_einvoicing", b.id)))).includes(false);
  const [openJobs, lowStock, openTickets, einvoices, unposted] = await Promise.all([
    fsmBusinesses.length > 0 ? getOpenJobsCount(fsmBusinesses.map((b) => b.id)) : null,
    inventoryBusinesses.length > 0
      ? Promise.all(inventoryBusinesses.map((b) => listLowStockAlerts(b.id))).then((alertCounts) =>
          alertCounts.reduce((sum, r) => sum + (r.ok ? r.data.length : 0), 0),
        )
      : null,
    crmBusinesses.length > 0 ? getOpenTicketsCount(crmBusinesses.map((b) => b.id)) : null,
    gstBusinesses.length > 0 && showEinvoices ? getEinvoicesThisMonthCount(gstBusinesses.map((b) => b.id)) : null,
    gstBusinesses.length > 0 && !showEinvoices
      ? Promise.all(gstBusinesses.map((b) => listUnpostedDocuments(b.id, 1000))).then((lists) => lists.reduce((sum, list) => sum + list.length, 0))
      : null,
  ]);

  if (openJobs !== null) {
    const slug = soleSlug(fsmBusinesses);
    widgets.push({ key: "fsm", label: "Service", icon: "Wrench", value: openJobs, detail: "open jobs", href: slug ? `/${slug}/service/jobs` : undefined });
  }
  if (lowStock !== null) {
    const slug = soleSlug(inventoryBusinesses);
    widgets.push({ key: "inventory", label: "Inventory", icon: "Package", value: lowStock, detail: "low-stock alerts", href: slug ? `/${slug}/inventory/alerts` : undefined });
  }
  if (openTickets !== null) {
    const slug = soleSlug(crmBusinesses);
    widgets.push({ key: "crm", label: "CRM", icon: "Inbox", value: openTickets, detail: "open tickets", href: slug ? `/${slug}/crm` : undefined });
  }
  if (einvoices !== null) {
    const slug = soleSlug(gstBusinesses);
    widgets.push({ key: "gst", label: "Finance", icon: "Landmark", value: einvoices, detail: "e-invoices this month", href: slug ? `/${slug}/finance/einvoicing` : undefined });
  }
  if (unposted !== null) {
    const slug = soleSlug(gstBusinesses);
    widgets.push({ key: "gst", label: "Finance", icon: "Landmark", value: unposted, detail: "documents not posted yet", href: slug ? `/${slug}/finance/dashboard` : undefined });
  }

  return { widgets, licensesByBusiness };
}

type AttentionItem = { key: string; message: string; href: string; actionLabel: string; severity: "warning" | "info" };

/**
 * The Executive Dashboard's own "needs attention" list -- pending license cancellations,
 * licenses already in their read-only grace period, and (for any business with GST/
 * Compliance licensed) a GST profile that's never been filled in. Every item links
 * straight to where it's fixed, per the "actionable data... quick links" ask -- this
 * is meant to be a short, scannable to-do list, not a status report.
 */
async function buildAttentionItems(
  businesses: { id: string; name: string; slug: string }[],
  licensesByBusiness: License[][],
): Promise<AttentionItem[]> {
  const items: AttentionItem[] = [];

  businesses.forEach((business, i) => {
    for (const license of licensesByBusiness[i] ?? []) {
      const moduleLabel = moduleRegistry.find((m) => m.key === license.module_key)?.name ?? license.module_key;
      if (license.status === "active" && license.cancel_at) {
        items.push({
          key: `cancel-${license.id}`,
          message: `${moduleLabel} for ${business.name} cancels on ${formatDate(license.cancel_at)}.`,
          href: "/dashboard/settings/licenses",
          actionLabel: "Undo",
          severity: "warning",
        });
      } else if (license.status === "grace") {
        items.push({
          key: `grace-${license.id}`,
          message: `${moduleLabel} for ${business.name} is in its read-only grace period${
            license.grace_ends_at ? ` until ${formatDate(license.grace_ends_at)}` : ""
          }.`,
          href: "/dashboard/settings/licenses",
          actionLabel: "Reactivate",
          severity: "warning",
        });
      }
    }
  });

  const gstBusinessIds = businesses
    .filter((_, i) => (licensesByBusiness[i] ?? []).some((l) => l.module_key === "gst" && (l.status === "active" || l.status === "grace")))
    .map((b) => b.id);
  if (gstBusinessIds.length > 0) {
    const profiles = await Promise.all(gstBusinessIds.map((id) => getGstProfile(id)));
    profiles.forEach((profile, i) => {
      if (profile?.gstin) return;
      const business = businesses.find((b) => b.id === gstBusinessIds[i]);
      if (!business) return;
      items.push({
        key: `gst-profile-${business.id}`,
        message: `${business.name} has Compliance licensed but no GSTIN set.`,
        href: `/${business.slug}/finance/profile`,
        actionLabel: "Set up",
        severity: "info",
      });
    });
  }

  return items;
}

function ModuleWidgetCard({ label, icon, value, detail, href }: { label: string; icon: string; value: number; detail: string; href?: string }) {
  const content = (
    <div className="flex flex-col gap-2 rounded-md border p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
          <ModuleIcon name={icon} className="size-3.5" />
          {label}
        </div>
        {href ? (
          <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground/60 transition-colors group-hover:text-foreground" aria-hidden="true" />
        ) : null}
      </div>
      <span className="text-2xl font-semibold">{value}</span>
      <span className="text-xs text-muted-foreground">{detail}</span>
    </div>
  );
  if (!href) return content;
  return (
    <Link href={href} className="group block rounded-md transition-colors hover:border-foreground/20">
      {content}
    </Link>
  );
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ business?: string; product?: string; industry?: string }>;
}) {
  const account = await getCurrentAccount();
  if (!account) redirect("/login");

  // RBAC-27: back to the invitation a signed-out invitee started from.
  const pendingInvite = (await cookies()).get("wa_pending_invite")?.value;
  if (pendingInvite) redirect(`/invite/${pendingInvite}`);

  const { business: businessFilter, product: productFilter, industry: industryFilter } = await searchParams;

  // Both cache()-wrapped by accountId -- when the dashboard layout already ran these for
  // this same request (it always does), this reuses that result instead of re-scanning
  // the account.
  const { businesses, allProducts, entries: workspaceEntries } = await getAccountWorkspaceEntries(
    account.id,
  );
  // The usage/prospect scan and the module widgets only share `businesses`, so they run
  // side by side rather than one after the other.
  const [{ usageByWorkspace, countsByWorkspace, prospects }, { widgets: moduleWidgets, licensesByBusiness }] =
    await Promise.all([getAccountUsageAndProspects(account.id), computeModuleWidgets(businesses)]);
  const attentionItems = await buildAttentionItems(businesses, licensesByBusiness);

  const prospectCounts = Object.values(countsByWorkspace).reduce(
    (sum, c) => ({
      total: sum.total + c.total,
      new: sum.new + c.new,
      qualified: sum.qualified + c.qualified,
      disqualified: sum.disqualified + c.disqualified,
    }),
    { total: 0, new: 0, qualified: 0, disqualified: 0 },
  );
  const usage = Object.values(usageByWorkspace).reduce(
    (sum, u) => ({ runs: sum.runs + u.totalRuns, cost: sum.cost + u.totalCost }),
    { runs: 0, cost: 0 },
  );

  // Slice-and-dice: a product filter is the most specific slice, then business, then
  // every workspace on the account. No query at all here -- just filtering the
  // account's already-fetched prospect list by which workspaces are in the slice.
  const slicedEntries = productFilter
    ? workspaceEntries.filter((e) => e.product.id === productFilter)
    : businessFilter
      ? workspaceEntries.filter((e) => e.business.id === businessFilter)
      : workspaceEntries;
  const slicedWorkspaceIds = new Set(slicedEntries.map((e) => e.workspace.id));
  // Business/product slice first, then industry -- a fourth dice on top of the same
  // in-memory list, no extra query. Industry lives on the prospect, not the
  // product/workspace, so it can only narrow within whatever business/product slice
  // is already selected.
  const businessOrProductSlicedProspects = prospects.filter((p) => slicedWorkspaceIds.has(p.workspace_id));
  const slicedProspects = industryFilter
    ? businessOrProductSlicedProspects.filter((p) => p.industry === industryFilter)
    : businessOrProductSlicedProspects;
  const funnel = computeConversionFunnel(slicedProspects);
  const wonCount = slicedProspects.filter((p) => p.outcome === "won").length;
  const winRate = computeWinRate(slicedProspects);
  const avgFitScore = computeAvgFitScore(slicedProspects);

  const trend = buildProspectTrend(slicedProspects);
  const statusBreakdown = buildStatusBreakdown(slicedProspects);
  const outcomeBreakdown = buildOutcomeBreakdown(slicedProspects);
  const industryBreakdown = buildIndustryBreakdown(slicedProspects);
  // Options for the industry select come from the business/product slice, before the
  // industry filter itself narrows further -- otherwise picking one industry would
  // immediately shrink the dropdown to just itself.
  const industryOptions = [...new Set(businessOrProductSlicedProspects.map((p) => p.industry).filter((v): v is string => Boolean(v)))].sort();

  const productsForFilter = businessFilter
    ? workspaceEntries.filter((e) => e.business.id === businessFilter)
    : workspaceEntries;

  // Per-product performance table + its "take action" button: prospect/won counts for
  // exactly the products in the current business/product slice (industry doesn't slice
  // this table -- a product either has prospects in that industry or it's still the
  // same product to act on).
  const productRows = slicedEntries.map((entry) => {
    const workspaceProspects = prospects.filter((p) => p.workspace_id === entry.workspace.id);
    return {
      entry,
      total: workspaceProspects.length,
      won: workspaceProspects.filter((p) => p.outcome === "won").length,
    };
  });

  return (
    // "print-area" opts this page into the global @media print rule (packages/core/src/
    // ui-theme.css) that was originally built for invoice printing -- that rule hides
    // *everything* (`body * { visibility: hidden }`) except whatever carries this exact
    // class. Without it, "Download PDF" (window.print()) produced nothing but blank
    // pages: the sidebar/topbar were correctly excluded via `print:hidden`, but this
    // page's own report content was never opted in, so the global rule hid that too.
    <main className="print-area mx-auto flex w-full max-w-4xl flex-1 flex-col gap-8">
      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Executive Dashboard</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Actionable data and key configuration across every module -- quick links
              to the areas you manage most.
            </p>
          </div>
          <DownloadPdfButton />
        </div>

        {/* Settings/admin shortcuts -- left out of the downloaded PDF (item #18): these
            are navigation, not report content, and a link is meaningless on paper. A
            bordered card (rather than bare flex-wrapped buttons) reads as one grouped
            "quick links" control instead of a ragged row that wraps 3-then-1 on mobile;
            the 2-col grid keeps every button full-width and evenly sized at phone
            widths, matching width once there's room for all four in one row. */}
        <div className="rounded-xl border border-border bg-card p-3 print:hidden">
          <p className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
            Quick links
          </p>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
            <Button asChild size="sm" variant="outline" className="w-full justify-start sm:w-auto sm:justify-center">
              <Link href="/dashboard/settings">
                <Settings2 className="size-3.5" aria-hidden="true" />
                Admin &amp; settings
              </Link>
            </Button>
            <Button asChild size="sm" variant="outline" className="w-full justify-start sm:w-auto sm:justify-center">
              <Link href="/dashboard/settings/licenses">
                <BadgeCheck className="size-3.5" aria-hidden="true" />
                Licenses
              </Link>
            </Button>
            <Button asChild size="sm" variant="outline" className="w-full justify-start sm:w-auto sm:justify-center">
              <Link href="/dashboard/settings/usage">
                <Gauge className="size-3.5" aria-hidden="true" />
                Usage
              </Link>
            </Button>
            <Button asChild size="sm" variant="outline" className="w-full justify-start sm:w-auto sm:justify-center">
              <Link href="/dashboard/settings/billing">
                <CreditCard className="size-3.5" aria-hidden="true" />
                Billing
              </Link>
            </Button>
          </div>
        </div>

      </section>

      <section>
        <h2 className="text-xl font-semibold">Overview</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Account-wide totals across every business and offering, regardless of which
          modules they have licensed.
        </p>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatCard label="Businesses" value={businesses.length} href="/dashboard/settings" />
          <StatCard label="Offerings" value={allProducts.length} href="#conversions" />
          <StatCard
            label="Prospects"
            value={prospectCounts.total}
            detail={
              prospectCounts.total > 0
                ? `${prospectCounts.qualified} qualified · ${prospectCounts.new} new`
                : undefined
            }
            href="#conversions"
          />
          <StatCard
            label="AI credits (month)"
            value={`${creditsUsedPercent(usage.cost, FREE_TIER_MONTHLY_COST_LIMIT_USD * Math.max(workspaceEntries.length, 1))}%`}
            detail={`${usage.runs} run${usage.runs === 1 ? "" : "s"} used`}
            href="/dashboard/settings/usage"
          />
        </div>
      </section>

      {moduleWidgets.length > 0 ? (
        <section>
          <h2 className="text-xl font-semibold">Modules</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            One glance at what each licensed module needs from you right now -- open
            jobs, low-stock alerts, open tickets, or e-invoices generated this month.
          </p>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {moduleWidgets.map((widget) => (
              <ModuleWidgetCard key={widget.key} label={widget.label} icon={widget.icon} value={widget.value} detail={widget.detail} href={widget.href} />
            ))}
          </div>
        </section>
      ) : null}

      <section id="conversions" className="flex scroll-mt-20 flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold">Conversions</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Discovery&apos;s outreach-to-customer pipeline -- win rate, fit scores, and
              the funnel from prospect to won customer. Slice by business, offering, or
              industry below.
            </p>
          </div>
          <form method="get" className="flex flex-wrap items-end gap-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="business">Business</Label>
              <NativeSelect id="business" name="business" defaultValue={businessFilter ?? ""}>
                <option value="">All businesses</option>
                {businesses.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="product">Offering</Label>
              <NativeSelect id="product" name="product" defaultValue={productFilter ?? ""}>
                <option value="">All offerings</option>
                {productsForFilter.map((e) => (
                  <option key={e.product.id} value={e.product.id}>
                    {e.product.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="industry">Industry</Label>
              <NativeSelect id="industry" name="industry" defaultValue={industryFilter ?? ""}>
                <option value="">All industries</option>
                {industryOptions.map((industry) => (
                  <option key={industry} value={industry}>
                    {industry}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <Button type="submit" size="sm" variant="outline">
              Apply
            </Button>
            {businessFilter || productFilter || industryFilter ? (
              <Button asChild size="sm" variant="ghost">
                <Link href="/dashboard">Clear</Link>
              </Button>
            ) : null}
          </form>
        </div>

        {workspaceEntries.length === 0 ? (
          <p className="text-muted-foreground">
            Use the business switcher in the sidebar to create your first business and
            start building a GTM workspace for a business offering.
          </p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <StatCard label="Win rate" value={winRate === null ? "--" : `${winRate}%`} detail="won / (won + lost)" />
              <StatCard label="Avg. fit score" value={avgFitScore === null ? "--" : avgFitScore} detail="of scored prospects" />
              <StatCard label="Reply rate" value={`${funnel.replyRate}%`} />
              <StatCard label="Customers (won)" value={wonCount} />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">New prospects (30 days)</CardTitle>
                </CardHeader>
                <CardContent>
                  <ProspectTrendChart data={trend} />
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">By status &amp; outcome</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-4">
                  <BreakdownBars items={statusBreakdown} />
                  <div className="border-t border-border pt-3">
                    <BreakdownBars items={outcomeBreakdown} />
                  </div>
                </CardContent>
              </Card>
            </div>

            {industryBreakdown.length > 0 ? (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Top industries</CardTitle>
                </CardHeader>
                <CardContent>
                  <BreakdownBars items={industryBreakdown} />
                </CardContent>
              </Card>
            ) : null}

            <ConversionFunnelPanel funnel={funnel} wonCount={wonCount} />

            {productRows.length > 0 ? (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Offerings in this slice</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col divide-y">
                  {productRows.map(({ entry, total, won }) => {
                    const basePath = `/${entry.business.slug}/discovery/offerings/${entry.product.id}`;
                    return (
                      <div key={entry.product.id} className="flex items-center justify-between gap-3 py-2.5 text-sm first:pt-0 last:pb-0">
                        <div className="min-w-0">
                          <p className="truncate font-medium">{entry.product.name}</p>
                          <p className="truncate text-xs text-muted-foreground">{entry.business.name}</p>
                        </div>
                        <div className="flex shrink-0 items-center gap-4">
                          <span className="text-xs text-muted-foreground">
                            {total} prospect{total === 1 ? "" : "s"}
                            {won > 0 ? ` · ${won} won` : ""}
                          </span>
                          <Button asChild size="sm" variant="outline">
                            <Link href={total > 0 ? `${basePath}/prospects` : `${basePath}/prospects/discover`}>
                              {total > 0 ? "View" : "Discover"}
                            </Link>
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </CardContent>
              </Card>
            ) : null}
          </>
        )}
      </section>

      {attentionItems.length > 0 ? (
        <section>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <AlertTriangle className="size-4 text-warning" aria-hidden="true" />
                Needs attention
              </CardTitle>
              <CardDescription>
                Pending license cancellations, licenses in their read-only grace
                period, and Compliance-licensed businesses with no GSTIN on file yet.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col divide-y">
              {attentionItems.map((item) => (
                <div key={item.key} className="flex items-center justify-between gap-3 py-2 text-sm first:pt-0 last:pb-0">
                  <div className="flex min-w-0 items-center gap-2">
                    <Badge variant={item.severity === "warning" ? "destructive" : "outline"} className="shrink-0">
                      {item.severity === "warning" ? "Action needed" : "Setup"}
                    </Badge>
                    <span className="min-w-0 truncate">{item.message}</span>
                  </div>
                  <Link href={item.href} className="flex shrink-0 items-center gap-1 text-sm font-medium text-primary hover:underline">
                    {item.actionLabel}
                    <ArrowRight className="size-3.5" aria-hidden="true" />
                  </Link>
                </div>
              ))}
            </CardContent>
          </Card>
        </section>
      ) : null}
      <FreeUseNotice />
    </main>
  );
}
