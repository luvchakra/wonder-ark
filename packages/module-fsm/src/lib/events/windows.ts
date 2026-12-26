import { addDays, dayInZone, instantInZone } from "@cofounderai/core/lib/business-time";

/** ARK-58: the days Service screens cover, on the business's own clock. Shared by each
 * page and its export, so the file always holds exactly what the page shows. */

/** From the start of today, for `days` days: `[start, end)`. */
export function todayWindow(timeZone: string, days = 1, now = new Date()): { day: string; start: string; end: string } {
  const day = dayInZone(now, timeZone);
  return { day, start: instantInZone(day, timeZone).toISOString(), end: instantInZone(addDays(day, days), timeZone).toISOString() };
}

function mondayOf(day: string): string {
  const dow = new Date(`${day}T00:00:00Z`).getUTCDay();
  return addDays(day, dow === 0 ? -6 : 1 - dow);
}

/** The schedule's days for an anchor date (today when blank) and view, as `[start, end)`. */
export function scheduleRange(
  filters: { date: string; view: "day" | "week" },
  timeZone: string,
  now = new Date(),
): { anchor: string; days: string[]; start: string; end: string } {
  const anchor = filters.date || dayInZone(now, timeZone);
  const days = filters.view === "week" ? Array.from({ length: 7 }, (_, i) => addDays(mondayOf(anchor), i)) : [anchor];
  return {
    anchor,
    days,
    start: instantInZone(days[0]!, timeZone).toISOString(),
    end: instantInZone(addDays(days[days.length - 1]!, 1), timeZone).toISOString(),
  };
}
