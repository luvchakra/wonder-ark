import { getBusinessTimeZone } from "@cofounderai/core/businesses/time-zone";
import { addDays, dayInZone } from "@cofounderai/core/lib/business-time";
import { scheduleRange } from "@cofounderai/module-fsm/lib/events/windows";
import { notFound } from "next/navigation";
import { resolveBusinessIdBySlug } from "@cofounderai/core/businesses/resolve";
import { getBusiness } from "@cofounderai/module-fsm/lib/tenancy/queries";
import { hasPermission } from "@cofounderai/core/rbac/require-permission";
import { listEventsForRange, listJobOptionsForScheduling, listOpportunityOptionsForScheduling } from "@cofounderai/module-fsm/lib/events/queries";
import { listEmployees, listTechnicianRoster } from "@cofounderai/module-fsm/lib/employees/queries";
import { listLowStockAlerts } from "@cofounderai/module-inventory/contract/index";
import { ScheduleCalendar } from "@cofounderai/module-fsm/components/schedule/schedule-calendar";
import {
  cancelEventAction,
  createEventAction,
  deleteEventAction,
  reassignEventAction,
  rescheduleEventAction,
  setTechnicianStatusAction,
  updateEventDescriptionAction,
} from "./actions";
import { ExportMenu } from "@cofounderai/core/export-ui/export-menu";

export default async function SchedulePage({
  params,
  searchParams,
}: {
  params: Promise<{ businessSlug: string }>;
  searchParams: Promise<{ date?: string; view?: string }>;
}) {
  const { businessSlug } = await params;
  const businessId = await resolveBusinessIdBySlug(businessSlug);
  if (!businessId) notFound();
  const { date, view: viewParam } = await searchParams;
  const business = await getBusiness(businessId);
  if (!business) notFound();

  const view: "day" | "week" = viewParam === "week" ? "week" : "day";
  const timeZone = await getBusinessTimeZone(businessId);
  const { anchor, days, start: rangeStart, end: rangeEnd } = scheduleRange(
    { date: date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : "", view },
    timeZone,
  );

  const [events, employees, technicianRoster, jobs, opportunities, canManage, canPrint] = await Promise.all([
    listEventsForRange(businessId, rangeStart, rangeEnd),
    listEmployees(businessId),
    listTechnicianRoster(businessId),
    listJobOptionsForScheduling(businessId),
    listOpportunityOptionsForScheduling(businessId),
    hasPermission(businessId, "schedule.manage"),
    hasPermission(businessId, "schedule.print_work_orders"),
  ]);

  // F-14: "stock.low surfaced to the dispatcher" -- the schedule page is this platform's
  // own dispatcher surface (no dedicated /service dashboard route exists yet). Degrades to
  // nothing when inventory isn't licensed (ADR-10's own normal-result contract, not an
  // exception) rather than showing an error.
  const lowStockResult = await listLowStockAlerts(businessId);
  const lowStockAlerts = lowStockResult.ok ? lowStockResult.data : [];

  const stepBy = view === "week" ? 7 : 1;
  const href = (d: string, v: "day" | "week") => `/${businessSlug}/service/schedule?date=${d}&view=${v}`;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Schedule</h1>
          <p className="mt-1 text-sm text-muted-foreground">Work, estimate, and reminder events for {business.name}, by technician.</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <ExportMenu exportId="fsm.schedule" businessSlug={businessSlug} params={{ date, view: viewParam }} formats={["xlsx", "csv"]} />
        </div>
      </div>

      {lowStockAlerts.length > 0 ? (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p className="font-medium">Low stock ({lowStockAlerts.length})</p>
          <ul className="mt-1 list-disc pl-5">
            {lowStockAlerts.slice(0, 5).map((a) => (
              <li key={a.id}>{a.title}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <ScheduleCalendar
        businessId={businessId}
        businessName={business.name}
        view={view}
        days={days}
        timeZone={timeZone}
        events={events}
        employees={employees}
        jobs={jobs}
        opportunities={opportunities}
        technicianRoster={technicianRoster}
        canManage={canManage}
        canPrint={canPrint}
        prevHref={href(addDays(anchor, -stepBy), view)}
        nextHref={href(addDays(anchor, stepBy), view)}
        todayHref={href(dayInZone(new Date(), timeZone), view)}
        dayViewHref={href(anchor, "day")}
        weekViewHref={href(anchor, "week")}
        createEventAction={createEventAction.bind(null, businessId)}
        rescheduleAction={rescheduleEventAction.bind(null, businessId)}
        reassignAction={reassignEventAction.bind(null, businessId)}
        updateDescriptionAction={updateEventDescriptionAction.bind(null, businessId)}
        cancelAction={cancelEventAction.bind(null, businessId)}
        deleteAction={deleteEventAction.bind(null, businessId)}
        setTechnicianStatusAction={setTechnicianStatusAction.bind(null, businessId)}
      />
    </div>
  );
}
