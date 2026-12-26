import { DEFAULT_TIME_ZONE } from "./business-time";

export const inr = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

export const num = new Intl.NumberFormat("en-IN");

/**
 * ARK-58: the clock a date is shown on: the default business zone, on the server (whose own
 * clock is UTC) and in the browser alike. The two must agree, or React throws the server's
 * page away and draws it again. Every business is in India today; one that isn't needs its
 * own zone passed down to here. A plain calendar date (`YYYY-MM-DD`) has no zone and always
 * shows as that day.
 */
function displayZone(value: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? "UTC" : DEFAULT_TIME_ZONE;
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
