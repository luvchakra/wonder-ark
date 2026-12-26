// EXP-FSM-06 -- Service schedule export: exactly the day or week the Schedule page is
// showing (its own `date` + `view` search params), every event on it.
import { getBusinessTimeZone } from "@cofounderai/core/businesses/time-zone";
import { scheduleRange } from "../lib/events/windows";
import type { ExportAdapter } from "@cofounderai/core/exports/server";
import { listEventsForRange } from "../lib/events/queries";
import type { ScheduleEventItem } from "../lib/events/types";
import { EVENT_KIND_LABEL, EVENT_STATUS_LABEL, labelFor } from "./labels";
import { describeEventsForExport, type EventDetails } from "./queries";

type Filters = { date: string; view: "day" | "week" };

type Row = ScheduleEventItem & { details: EventDetails | undefined };

export const fsmScheduleExport: ExportAdapter<Filters> = {
  id: "fsm.schedule",
  module: "fsm",
  // Viewing the schedule takes the fsm licence and business membership (RLS) only --
  // `schedule.manage` / `schedule.print_work_orders` gate its edit and print actions.
  permissions: [],
  parseFilters: (params) => {
    const date = params.get("date") ?? "";
    return {
      date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : "",
      view: params.get("view") === "week" ? "week" : "day",
    };
  },
  describeFilters: (f) => {
    const day = f.date || "today";
    return { View: f.view === "week" ? "Week" : "Day", Dates: f.view === "week" ? `Week of ${day}` : day };
  },
  async load(context, filters) {
    const range = scheduleRange(filters, await getBusinessTimeZone(context.businessId));
    const events = await listEventsForRange(context.businessId, range.start, range.end);
    const details = await describeEventsForExport(events);
    const rows: Row[] = events.map((e) => ({ ...e, details: details.get(e.id) }));
    const period = range.days.length > 1 ? `${range.days[0]} to ${range.days[range.days.length - 1]}` : range.days[0] ?? "";

    return {
      module: "fsm",
      resource: "schedule",
      title: "Service schedule",
      metadata: { Period: period, View: filters.view === "week" ? "Week" : "Day" },
      sheets: [
        {
          sheetName: "Schedule",
          columns: [
            { key: "event", header: "Event", getValue: (r: Row) => labelFor(EVENT_KIND_LABEL, r.kind) },
            { key: "subject", header: "Job / opportunity #", getValue: (r: Row) => r.subject_label },
            { key: "linked", header: "Linked to", getValue: (r: Row) => (r.job_id ? "Job" : r.opportunity_id ? "Opportunity" : null) },
            { key: "customer", header: "Customer", getValue: (r: Row) => r.party_name },
            { key: "technician", header: "Technician", getValue: (r: Row) => r.details?.technician_names ?? [] },
            { key: "start", header: "Start", type: "datetime", getValue: (r: Row) => r.starts_at },
            { key: "end", header: "End", type: "datetime", getValue: (r: Row) => r.ends_at },
            { key: "all_day", header: "All day", type: "boolean", getValue: (r: Row) => r.all_day },
            { key: "status", header: "Status", getValue: (r: Row) => labelFor(EVENT_STATUS_LABEL, r.status) },
            { key: "arrival_from", header: "Arrival window start", type: "datetime", getValue: (r: Row) => r.arrival_window_start },
            { key: "arrival_to", header: "Arrival window end", type: "datetime", getValue: (r: Row) => r.arrival_window_end },
            { key: "location", header: "Location", getValue: (r: Row) => r.details?.location },
            { key: "notes", header: "Notes", getValue: (r: Row) => r.description },
          ],
          rows,
        },
      ],
    };
  },
};
