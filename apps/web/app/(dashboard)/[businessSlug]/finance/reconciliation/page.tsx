import { businessToday } from "@cofounderai/core/businesses/time-zone";
import { notFound } from "next/navigation";
import { resolveBusinessIdBySlug } from "@cofounderai/core/businesses/resolve";
import { getBusiness } from "@cofounderai/module-gst/lib/tenancy/queries";
import { listReconciliationExceptions } from "@cofounderai/module-gst/lib/exceptions/queries";
import { hasPermission } from "@cofounderai/core/rbac/require-permission";
import { Label } from "@cofounderai/core/ui/label";
import { SubmitButton } from "@cofounderai/core/ui/submit-button";
import { ExceptionsList } from "@cofounderai/module-gst/components/reconciliation/exceptions-list";
import { syncReconciliationExceptionsAction, resolveExceptionAction, dismissExceptionAction } from "./actions";
import { PeriodPicker } from "./period-picker";
import { ExportMenu } from "@cofounderai/core/export-ui/export-menu";

/**
 * COMPLY-P0-08.6/COMPLY-P0-11 (Reconciliation Exceptions UI): the first real screen for
 * this whole epic's own exception queue (COMPLY-P0-08.2 matching, COMPLY-P0-08.4 IMS,
 * COMPLY-P0-08.6 the queue itself) -- until this page, every one of those stories was
 * lib-only, each explicitly deferring "a real UI" to this epic. Same `?period=YYYY-MM`
 * convention as `gst/filing/page.tsx` (a plain GET form, full page reload).
 */
export default async function ComplianceReconciliationPage({
  params,
  searchParams,
}: {
  params: Promise<{ businessSlug: string }>;
  searchParams: Promise<{ period?: string }>;
}) {
  const { businessSlug } = await params;
  const businessId = await resolveBusinessIdBySlug(businessSlug);
  if (!businessId) notFound();
  const { period: periodParam } = await searchParams;
  const period = periodParam || (await businessToday(businessId)).slice(0, 7);

  const [business, exceptions, canManage] = await Promise.all([
    getBusiness(businessId),
    listReconciliationExceptions(businessId, period),
    hasPermission(businessId, "gst.manage_reconciliation"),
  ]);
  if (!business) notFound();

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Reconciliation</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            GSTR-2B matching and IMS exceptions for {business.name}, by return period.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <ExportMenu exportId="finance.reconciliation-exceptions" businessSlug={businessSlug} params={{ period }} />
        </div>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <form method="GET" className="flex flex-col gap-1.5">
          <Label htmlFor="reconciliation-period">Period</Label>
          <PeriodPicker defaultValue={period} />
        </form>
        {canManage ? (
          <form action={syncReconciliationExceptionsAction.bind(null, businessId, period)}>
            <SubmitButton variant="outline" size="sm" pendingText="Syncing...">
              Sync exceptions
            </SubmitButton>
          </form>
        ) : null}
      </div>

      <ExceptionsList
        exceptions={exceptions}
        resolveAction={resolveExceptionAction.bind(null, businessId)}
        dismissAction={dismissExceptionAction.bind(null, businessId)}
      />
    </div>
  );
}
