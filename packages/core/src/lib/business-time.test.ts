import { describe, expect, it } from "vitest";
import { addDays, dayInZone, instantInZone, safeTimeZone, wallClockInZone } from "./business-time";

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
