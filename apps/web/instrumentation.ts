import type { Instrumentation } from "next";
import { after } from "next/server";
import { setEventDrainRunner } from "@cofounderai/core/events/drain-soon";

/**
 * EVENTS-01: tells core how to process queued events right after an action
 * (packages/core/src/events/drain-soon.ts). The handlers are loaded only when there is
 * something to process, so they add nothing to a cold start.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // BRAND-14: the published name, logo and colours, before the first request is answered.
  await (await import("@cofounderai/core/brand/load")).loadBrandUncached();
  setEventDrainRunner(async (businessId) => (await import("./lib/drain-events")).drainBusinessEvents(businessId));
}

/**
 * HUB-03: Next.js calls this for every error nothing else caught, in a page, an API route, a
 * server action or the proxy. Only the route pattern is passed on: `request` holds the real
 * URL and headers.
 */
export const onRequestError: Instrumentation.onRequestError = async (error, _request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.VERCEL_ENV !== "production") return;
  const reported = import("@cofounderai/core/admin/crash-alerts").then(({ reportCrash }) =>
    reportCrash({ source: "server", error, route: context.routePath, routeType: context.routeType }),
  );
  try {
    // A failed render doesn't wait for this hook, so ask for the time to finish.
    after(reported);
  } catch {
    // Outside a request scope, as for an API route, where Next.js awaits the hook instead.
  }
  await reported;
};
