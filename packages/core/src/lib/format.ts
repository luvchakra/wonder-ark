import { DEFAULT_TIME_ZONE } from "./business-time";

export const inr = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

export const num = new Intl.NumberFormat("en-IN");

/**
 * ARK-58: the clock a date is shown on. In the browser, the reader's own. On the server,
 * whose own clock is UTC, the default business zone, so the first paint isn't 5.5 hours
 * early. A plain calendar date (`YYYY-MM-DD`) has no zone and always shows as that day.
 */
function displayZone(value: string): string | undefined {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return "UTC";
  return typeof window === "undefined" ? DEFAULT_TIME_ZONE : undefined;
}

export function formatDate(value: string) {
  return new Date(value).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: displayZone(value),
  });
}

export function formatDateTime(value: string) {
  return new Date(value).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: displayZone(value),
  });
}

export function formatTime(value: string) {
  return new Date(value).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: displayZone(value) });
}
