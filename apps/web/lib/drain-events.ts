import { drainDomainEvents, type DrainResult } from "@cofounderai/core/events/drain";
// Side-effect imports: each fills core/events/registry.ts's in-process handler map before
// any drain runs (00-MASTER-PLAN.md's module contract layout) -- an event whose type has no
// handler registered fails permanently on its very next drain attempt.
import "@cofounderai/core/licensing/event-handlers";
import "@cofounderai/core/billing/event-handlers";
import "@cofounderai/core/rbac/event-handlers";
import "@cofounderai/module-inventory/events/handlers";
import "@cofounderai/module-fsm/events/handlers";
import "@cofounderai/module-gst/events/handlers";
import "@cofounderai/module-crm/events/handlers";
import "@cofounderai/module-discovery/events/handlers";

/** Everything due, for every business: the daily run. */
export function drainAllEvents(): Promise<DrainResult> {
  return drainDomainEvents();
}

/** EVENTS-01: what one business has due, right after an action in it. Short, because it
 * shares the action's own time limit; anything left waits for the daily run. */
export function drainBusinessEvents(businessId: string): Promise<DrainResult> {
  return drainDomainEvents({ businessId, budgetMs: 25_000 });
}
