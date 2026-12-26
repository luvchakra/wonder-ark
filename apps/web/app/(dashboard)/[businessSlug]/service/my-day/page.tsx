import { getBusinessTimeZone } from "@cofounderai/core/businesses/time-zone";
import { todayWindow } from "@cofounderai/module-fsm/lib/events/windows";
import { notFound } from "next/navigation";
import { resolveBusinessIdBySlug } from "@cofounderai/core/businesses/resolve";
import { getBusiness } from "@cofounderai/module-fsm/lib/tenancy/queries";
import { hasPermission } from "@cofounderai/core/rbac/require-permission";
import { getCurrentEmployee } from "@cofounderai/module-fsm/lib/employees/queries";
import { listMyEventsForRange } from "@cofounderai/module-fsm/lib/events/queries";
import { getOpenTimeEntry } from "@cofounderai/module-fsm/lib/time-entries/queries";
import { MyDayList } from "@cofounderai/module-fsm/components/field/my-day-list";
import { clockInAction, clockOutAction, markEventArrivedAction, markEventDoneAction, notifyOnTheWayAction } from "./actions";
import { ExportMenu } from "@cofounderai/core/export-ui/export-menu";

export default async function MyDayPage({ params }: { params: Promise<{ businessSlug: string }> }) {
  const { businessSlug } = await params;
  const businessId = await resolveBusinessIdBySlug(businessSlug);
  if (!businessId) notFound();
  const business = await getBusiness(businessId);
  if (!business) notFound();

  const employee = await getCurrentEmployee(businessId);
  if (!employee) {
    return (
      <div className="flex flex-col gap-2">
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">My Day</h1>
        <p className="text-sm text-muted-foreground">
          You aren&apos;t set up as a technician for {business.name} yet -- an owner or admin can add you from the Schedule page.
        </p>
      </div>
    );
  }

  const { start: rangeStart, end: rangeEnd } = todayWindow(await getBusinessTimeZone(businessId));

  const [events, openTimeEntry, canManageEvents, canClockInOut] = await Promise.all([
    listMyEventsForRange(businessId, employee.id, rangeStart, rangeEnd),
    getOpenTimeEntry(businessId),
    hasPermission(businessId, "schedule.manage"),
    hasPermission(businessId, "time_entries.edit"),
  ]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">My Day</h1>
          <p className="mt-1 text-sm text-muted-foreground">Today&apos;s schedule for {business.name}.</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <ExportMenu exportId="fsm.my-day" businessSlug={businessSlug} />
        </div>
      </div>

      <MyDayList
        events={events}
        openTimeEntry={openTimeEntry}
        canManageEvents={canManageEvents}
        canClockInOut={canClockInOut}
        jobsBasePath={`/${businessSlug}/service/jobs`}
        opportunitiesBasePath={`/${businessSlug}/service/opportunities`}
        notifyOnTheWayAction={notifyOnTheWayAction.bind(null, businessId)}
        markArrivedAction={markEventArrivedAction.bind(null, businessId)}
        markDoneAction={markEventDoneAction.bind(null, businessId)}
        clockInAction={clockInAction.bind(null, businessId)}
        clockOutAction={clockOutAction.bind(null, businessId)}
      />
    </div>
  );
}
