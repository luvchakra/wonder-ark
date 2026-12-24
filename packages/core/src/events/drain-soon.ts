import { after } from "next/server";

/**
 * EVENTS-01: work queued in `core.domain_events` is done right after the action that queued
 * it, instead of waiting for the daily `/api/cron/drain-events`, which stays as the backstop.
 *
 * Core can't import the modules' event handlers (ADR-1), so the app hands in the function
 * that loads them and drains (apps/web/instrumentation.ts). It is kept on `globalThis`
 * because Next bundles the instrumentation file apart from the routes: a module-level
 * variable set there would never be seen here.
 */
type DrainRunner = (businessId: string) => Promise<unknown>;
const RUNNER = Symbol.for("wonderark.events.drain-runner");
const holder = globalThis as unknown as Record<symbol, DrainRunner | undefined>;

export function setEventDrainRunner(runner: DrainRunner | undefined): void {
  holder[RUNNER] = runner;
}

/** Businesses with a drain scheduled but not started: it will see whatever is queued until then. */
const scheduled = new Set<string>();

/**
 * Drains one business's due events once the current response has been sent. Never throws and
 * never delays the caller: the events are already stored, so if this can't run (no request in
 * scope, such as a script) or fails, the daily drain does them.
 */
export function drainSoon(businessId: string): void {
  const runner = holder[RUNNER];
  if (!runner || scheduled.has(businessId)) return;
  try {
    after(async () => {
      scheduled.delete(businessId);
      try {
        await runner(businessId);
      } catch (error) {
        console.error("[events] could not process queued work right away; the daily run will retry it:", error instanceof Error ? error.message : error);
      }
    });
    scheduled.add(businessId);
  } catch {
    // Called outside a request, where there is no response to wait for.
  }
}
