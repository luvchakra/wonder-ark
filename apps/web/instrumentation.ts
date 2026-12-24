import { setEventDrainRunner } from "@cofounderai/core/events/drain-soon";

/**
 * EVENTS-01: tells core how to process queued events right after an action
 * (packages/core/src/events/drain-soon.ts). The handlers are loaded only when there is
 * something to process, so they add nothing to a cold start.
 */
export function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  setEventDrainRunner(async (businessId) => (await import("./lib/drain-events")).drainBusinessEvents(businessId));
}
