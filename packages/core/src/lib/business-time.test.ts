import { afterEach, describe, expect, it } from "vitest";
import { addDays, dayInZone, fromLocalInput, instantInZone, localToday, safeTimeZone, toLocalInput, wallClockInZone } from "./business-time";
import { formatDate, formatDateTime } from "./format";

describe("business time (ARK-58)", () => {
  it("is already the next day in India from 18:30 UTC", () => {
    expect(dayInZone(new Date("2026-12-25T18:29:00Z"), "Asia/Kolkata")).toBe("2026-12-25");
    expect(dayInZone(new Date("2026-12-25T18:30:00Z"), "Asia/Kolkata")).toBe("2026-12-26");
    expect(dayInZone(new Date("2026-12-26T02:00:00Z"), "America/New_York")).toBe("2026-12-25");
  });

  it("starts a day at the business's midnight, across a clock change", () => {
    expect(instantInZone("2026-12-26", "Asia/Kolkata").toISOString()).toBe("2026-12-25T18:30:00.000Z");
    // New York moves its clocks at 02:00 on 2026-03-08.
    expect(instantInZone("2026-03-08", "America/New_York").toISOString()).toBe("2026-03-08T05:00:00.000Z");
    expect(instantInZone("2026-03-09", "America/New_York").toISOString()).toBe("2026-03-09T04:00:00.000Z");
  });

  it("round-trips a wall-clock time", () => {
    const at = instantInZone("2026-12-26T09:15", "Asia/Kolkata");
    expect(at.toISOString()).toBe("2026-12-26T03:45:00.000Z");
    expect(wallClockInZone(at, "Asia/Kolkata")).toBe("2026-12-26T09:15");
  });

  it("adds days over a year end", () => expect(addDays("2026-12-31", 1)).toBe("2027-01-01"));

  it("falls back when the saved zone is missing or not a zone", () => {
    expect(safeTimeZone(null)).toBe("Asia/Kolkata");
    expect(safeTimeZone("Mars/Base")).toBe("Asia/Kolkata");
    expect(safeTimeZone("Asia/Singapore")).toBe("Asia/Singapore");
  });
});

describe("what the browser and the server draw", () => {
  const zone = process.env.TZ;
  afterEach(() => {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  });

  it.each(["UTC", "Asia/Kolkata", "America/New_York"])("is the same with the clock in %s", (tz) => {
    process.env.TZ = tz;
    expect(formatDateTime("2026-12-25T20:00:00Z")).toMatch(/26 Dec 2026, 01:30/);
    expect(formatDate("2026-12-25T20:00:00Z")).toBe("26 Dec 2026");
    expect(formatDate("2026-12-25")).toBe("25 Dec 2026");
    expect(localToday(new Date("2026-12-25T20:00:00Z"))).toBe("2026-12-26");
  });
});

describe("a typed date and time", () => {
  it("means India's clock, and comes back as it was typed", () => {
    expect(fromLocalInput("2026-12-27T09:00")).toBe("2026-12-27T03:30:00.000Z");
    expect(toLocalInput("2026-12-27T03:30:00.000Z")).toBe("2026-12-27T09:00");
    expect(fromLocalInput("")).toBe("");
    expect(toLocalInput(null)).toBe("");
  });
});
