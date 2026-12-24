/** EVENTS-01: work follows the response, once per business, and never breaks the action. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { after } = vi.hoisted(() => ({ after: vi.fn() }));
vi.mock("next/server", () => ({ after }));

const { drainSoon, setEventDrainRunner } = await import("./drain-soon");
const runScheduled = async () => { for (const [callback] of after.mock.calls.splice(0)) await callback(); };

beforeEach(() => {
  after.mockReset();
  setEventDrainRunner(undefined);
});

describe("drainSoon", () => {
  it("waits for the response, then drains that business once however much was queued", async () => {
    const runner = vi.fn(async () => undefined);
    setEventDrainRunner(runner);
    drainSoon("b1");
    drainSoon("b1");
    drainSoon("b2");
    expect(runner).not.toHaveBeenCalled();
    await runScheduled();
    expect(runner.mock.calls).toEqual([["b1"], ["b2"]]);
    drainSoon("b1");
    expect(after).toHaveBeenCalledTimes(1);
    await runScheduled();
  });

  it("logs a failure instead of throwing, and can run again", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    setEventDrainRunner(async () => { throw new Error("down"); });
    drainSoon("b1");
    await expect(runScheduled()).resolves.toBeUndefined();
    expect(log).toHaveBeenCalled();
    drainSoon("b1");
    expect(after).toHaveBeenCalledTimes(1);
    await runScheduled();
    log.mockRestore();
  });

  it("leaves the work to the daily run outside a request, or where no runner is set", () => {
    drainSoon("b1");
    expect(after).not.toHaveBeenCalled();
    setEventDrainRunner(vi.fn());
    after.mockImplementation(() => { throw new Error("outside a request scope"); });
    expect(() => drainSoon("b1")).not.toThrow();
  });
});
