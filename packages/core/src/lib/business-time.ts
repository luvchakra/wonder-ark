import { toDateOnly, toZonedIso, zonedParts } from "../exports/format";

/**
 * ARK-58 -- dates and times on the business's own clock. The server runs in UTC, so
 * `new Date().toISOString().slice(0, 10)` is still yesterday in India until 05:30, and
 * an unzoned `toLocaleString()` is 5.5 hours early. Pure: safe in client components.
 */

/** The zone a business without a saved (or with an unusable) one is taken to be in. */
export const DEFAULT_TIME_ZONE = "Asia/Kolkata";

export function safeTimeZone(timeZone: string | null | undefined): string {
  if (!timeZone) return DEFAULT_TIME_ZONE;
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone });
    return timeZone;
  } catch {
    return DEFAULT_TIME_ZONE;
  }
}

/** The calendar day (`YYYY-MM-DD`) an instant falls on in a zone. */
export function dayInZone(instant: Date, timeZone: string): string {
  return toDateOnly(instant, timeZone) as string;
}

/** Calendar arithmetic on a plain day, with no zone involved. */
export function addDays(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The instant a wall-clock time (`YYYY-MM-DD`, or `YYYY-MM-DDTHH:mm`) happens in a zone. */
export function instantInZone(wallClock: string, timeZone: string): Date {
  const wanted = Date.parse(wallClock.length === 10 ? `${wallClock}T00:00:00Z` : `${wallClock.slice(0, 16)}:00Z`);
  let guess = wanted;
  // Twice, because the offset at the first guess can differ from the one at the answer
  // when the clocks change in between.
  for (let i = 0; i < 2; i++) {
    const p = zonedParts(new Date(guess), timeZone);
    guess += wanted - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  }
  return new Date(guess);
}

/** `YYYY-MM-DDTHH:mm` on the zone's clock, the shape a `datetime-local` input takes. */
export function wallClockInZone(instant: Date, timeZone: string): string {
  return (toZonedIso(instant, timeZone) as string).slice(0, 16);
}

/** Today, for a date field's default in a client component: the same day on the server and in
 * the browser, whatever clock either is on. */
export function localToday(now = new Date()): string {
  return dayInZone(now, DEFAULT_TIME_ZONE);
}

/** A saved instant as a `datetime-local` input shows it, on the same clock `formatDateTime` uses. */
export function toLocalInput(iso: string | null | undefined): string {
  return iso ? wallClockInZone(new Date(iso), DEFAULT_TIME_ZONE) : "";
}

/** What was typed into that input, as the instant it means. Without this the server reads it on
 * its own clock, 5.5 hours late. Blank or unreadable text is passed on for validation to refuse. */
export function fromLocalInput(typed: string): string {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(typed) ? instantInZone(typed, DEFAULT_TIME_ZONE).toISOString() : typed;
}
