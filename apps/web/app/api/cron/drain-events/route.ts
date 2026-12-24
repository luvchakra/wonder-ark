import { NextResponse } from "next/server";
import { bearerTokenMatches } from "@cofounderai/core/lib/timing-safe";
import { drainAllEvents } from "../../../../lib/drain-events";

/**
 * Drains due core.domain_events (D-9) -- point a Vercel Cron job (or any scheduler) at
 * this route. Authenticated the same way as the other webhook routes here (a shared
 * secret header), since the caller is a scheduler, not a logged-in user -- Vercel Cron's
 * own convention is `Authorization: Bearer <CRON_SECRET>`.
 *
 * EVENTS-01: most events are done right after the action that queued them
 * (core/events/drain-soon.ts). This daily run is the backstop: retries, and whatever an
 * action couldn't finish. It keeps going until nothing is due or its time is nearly up.
 */
export const maxDuration = 300;

export async function GET(request: Request) {
  if (!bearerTokenMatches(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const result = await drainAllEvents();
  return NextResponse.json(result);
}
