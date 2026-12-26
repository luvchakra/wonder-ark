import { businessToday } from "@cofounderai/core/businesses/time-zone";
import { notFound } from "next/navigation";
import { resolveBusinessIdBySlug } from "@cofounderai/core/businesses/resolve";
import { getHiddenFeatures } from "@cofounderai/core/entitlements/launch-features";
import { getBusiness } from "@cofounderai/module-gst/lib/tenancy/queries";
import { getComplianceDashboard } from "@cofounderai/module-gst/lib/dashboard/queries";
import { getRiskDashboard } from "@cofounderai/module-gst/lib/risk/queries";
import { getFilingCalendar } from "@cofounderai/module-gst/lib/calendar/queries";
import { ComplianceDashboardView } from "@cofounderai/module-gst/components/dashboard/compliance-dashboard-view";
import { RiskSignalsList } from "@cofounderai/module-gst/components/risk/risk-signals-list";
import { UpcomingFilingsList } from "@cofounderai/module-gst/components/calendar/upcoming-filings-list";
import { Card, CardContent, CardHeader, CardTitle } from "@cofounderai/core/ui/card";
import {
  getFinanceSnapshot,
  listUnpostedDocuments,
} from "@cofounderai/module-gst/lib/accounting/dashboard-queries";
import {
  FinanceSnapshotCards,
  UnpostedDocumentsNotice,
} from "@cofounderai/module-gst/components/accounting/finance-snapshot";
import { getFinanceActivation } from "@cofounderai/module-gst/lib/activation/queries";
import { ActivationBanner } from "@cofounderai/module-gst/components/activation/activation-banner";
import { ExportMenu } from "@cofounderai/core/export-ui/export-menu";

/**
 * COMPLY-P0-11.1 (Overview Dashboard): extends the existing month-snapshot dashboard
 * (built in an earlier slice, S-2/Epic 6) with the two cross-epic views this whole
 * backlog's own Epic 09/10 work exists to surface -- real compliance risk (COMPLY-P0-09.5)
 * and the real upcoming filing calendar (COMPLY-P0-09.1) -- rather than a second,
 * competing dashboard page. Both sections reuse `RiskSignalsList`/`UpcomingFilingsList`,
 * each a responsive table-on-desktop/cards-on-mobile component with real row-level
 * actions (COMPLY-P0-11.2/11.3/11.4) and a status hierarchy that never relies on color
 * alone (COMPLY-P0-11.5).
 *
 * Now also the module's own front page since the Compliance -> Finance rename: the money
 * snapshot (cash, receivables, payables, profit) goes above the compliance sections
 * rather than onto a second competing dashboard, for the same reason this page absorbed
 * risk and the filing calendar instead of spawning pages of their own. Money first,
 * because that is what someone opens Finance to see; the GST snapshot it was built for
 * follows directly underneath.
 */
export default async function ComplianceDashboardPage({
  params,
}: {
  params: Promise<{ businessSlug: string }>;
}) {
  const { businessSlug } = await params;
  const businessId = await resolveBusinessIdBySlug(businessSlug);
  if (!businessId) notFound();
  const business = await getBusiness(businessId);
  if (!business) notFound();

  const asOf = await businessToday(businessId);
  const [data, riskDashboard, filingCalendar, snapshot, unposted, activation, hidden] = await Promise.all([
    getComplianceDashboard(businessId),
    getRiskDashboard(businessId, asOf),
    getFilingCalendar(businessId, { monthsBack: 1, monthsForward: 2, quartersBack: 0, quartersForward: 1 }),
    getFinanceSnapshot(businessId),
    listUnpostedDocuments(businessId),
    getFinanceActivation(businessId),
    getHiddenFeatures(businessId),
  ]);
  const financePath = `/${businessSlug}/finance`;

  const upcomingFilings = [...filingCalendar].sort((a, b) => a.dueDate.localeCompare(b.dueDate)).slice(0, 6);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Finance dashboard</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {business.name} -- where the money stands, and this month&apos;s GST snapshot.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <ExportMenu exportId="finance.dashboard" businessSlug={businessSlug} kind="dashboard" />
        </div>
      </div>

      {activation.activatedAt === null ? <ActivationBanner basePath={financePath} /> : null}

      <FinanceSnapshotCards snapshot={snapshot} basePath={financePath} />

      <UnpostedDocumentsNotice
        documents={unposted}
        basePath={financePath}
        hasAccounts={snapshot.hasAccounts}
      />

      <ComplianceDashboardView businessId={businessId} data={data} showEinvoicing={!hidden.includes("finance_einvoicing")} />

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-3 pb-2">
          <CardTitle className="text-base">Compliance risk</CardTitle>
          {riskDashboard.signals.length > 0 ? (
            <span className="text-xs text-muted-foreground">
              {riskDashboard.counts.high} high · {riskDashboard.counts.medium} medium · {riskDashboard.counts.low} low
            </span>
          ) : null}
        </CardHeader>
        <CardContent>
          <RiskSignalsList businessId={businessId} signals={riskDashboard.signals} hiddenFeatures={hidden} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Upcoming filings</CardTitle>
        </CardHeader>
        <CardContent>
          <UpcomingFilingsList businessId={businessId} obligations={upcomingFilings} asOf={asOf} />
        </CardContent>
      </Card>
    </div>
  );
}
