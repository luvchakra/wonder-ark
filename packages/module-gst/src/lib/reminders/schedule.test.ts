import { describe, expect, it } from "vitest";
import { daysUntil, pendingReminderLeadDays, periodsToRemind } from "./schedule";

describe("daysUntil", () => {
  it("is positive for a future date", () => {
    expect(daysUntil("2026-09-20", "2026-09-13")).toBe(7);
  });

  it("is zero for today", () => {
    expect(daysUntil("2026-09-13", "2026-09-13")).toBe(0);
  });

  it("is negative for a past date", () => {
    expect(daysUntil("2026-09-13", "2026-09-20")).toBe(-7);
  });
});

describe("pendingReminderLeadDays", () => {
  it("fires the 7-day threshold once within 7 days of the due date", () => {
    expect(pendingReminderLeadDays("2026-09-20", "2026-09-13", [])).toEqual([7]);
  });

  it("fires both thresholds at once for a cron that only just started tracking this obligation 1 day out", () => {
    expect(pendingReminderLeadDays("2026-09-20", "2026-09-19", [])).toEqual([7, 1]);
  });

  it("does not re-fire an already-sent threshold", () => {
    expect(pendingReminderLeadDays("2026-09-20", "2026-09-19", [7])).toEqual([1]);
  });

  it("fires nothing once every configured threshold has already been sent", () => {
    expect(pendingReminderLeadDays("2026-09-20", "2026-09-19", [7, 1])).toEqual([]);
  });

  it("fires nothing more than 7 days out", () => {
    expect(pendingReminderLeadDays("2026-09-20", "2026-09-01", [])).toEqual([]);
  });

  it("fires nothing once the due date has already passed -- that's overdue detection's job, not a reminder's", () => {
    expect(pendingReminderLeadDays("2026-09-20", "2026-09-21", [])).toEqual([]);
  });

  it("respects a custom configured lead-day list", () => {
    expect(pendingReminderLeadDays("2026-09-20", "2026-09-17", [], [3])).toEqual([3]);
    expect(pendingReminderLeadDays("2026-09-20", "2026-09-10", [], [3])).toEqual([]);
  });
});

describe("periodsToRemind", () => {
  const ends = (today: string, frequency: "monthly" | "quarterly", registeredFrom: string | null = null) => {
    const { filing, annual } = periodsToRemind(today, frequency, registeredFrom);
    return { filing: filing.map((p) => p.periodEnd), annual: annual.map((p) => p.periodEnd) };
  };

  it("includes the period that has just ended, whose return is the one coming due", () => {
    // December's GSTR-1 is due on 11 January, a week after this.
    expect(ends("2027-01-04", "monthly")).toEqual({ filing: ["2026-12-31", "2027-01-31"], annual: ["2026-03-31", "2027-03-31"] });
    expect(ends("2027-01-06", "quarterly").filing).toEqual(["2026-12-31", "2027-03-31"]);
  });

  it("leaves out periods that ended before the business was registered", () => {
    expect(ends("2027-01-04", "monthly", "2027-01-01")).toEqual({ filing: ["2027-01-31"], annual: ["2027-03-31"] });
    expect(ends("2027-01-04", "monthly", "2026-12-20").filing).toEqual(["2026-12-31", "2027-01-31"]);
  });
});
