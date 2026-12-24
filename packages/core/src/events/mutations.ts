import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "../db/server";
import { drainSoon } from "./drain-soon";
import type { DomainEvent } from "./types";

/**
 * Publishes a domain event -- mechanism 3 of the three legal ways modules communicate
 * (00-MASTER-PLAN.md §6): use this when you don't need an answer now. Runs as the
 * calling user through the normal RLS-scoped client by default, same as any other
 * write -- a publisher normally always has a real business_id it's already a member of.
 *
 * `client` (CRM-07.11): the one exception is a session-less webhook capturing a domain
 * event on a business's behalf with no logged-in user to authorize it (e.g. auto-created
 * lead capture) -- same optional-override DI shape `interactions/matching.ts#CrmClientOverrides`
 * and `parties/mutations.ts#createParty()` already use elsewhere in this codebase.
 *
 * `requiredModule`: set this when the event only makes sense to act on once a specific
 * module is licensed (e.g. an inventory-consuming event published while inventory isn't
 * licensed yet) -- the drain loop parks it instead of failing it, and
 * activateLicense() (C-4) replays every parked event for that module once it's bought.
 * Leave it unset for an event any licensed-by-default consumer can act on immediately.
 *
 * The event is acted on right after the current response (./drain-soon.ts). `immediate:
 * false` leaves it to the daily drain: for work the publisher already attempts itself, where
 * the event is only the fallback, or that is too heavy to follow a request.
 */
export async function publish(
  input: {
    businessId: string;
    type: string;
    payload?: Record<string, unknown>;
    requiredModule?: string;
    immediate?: boolean;
  },
  client?: SupabaseClient,
): Promise<DomainEvent> {
  const supabase = client ?? (await createClient({ schema: "core" }));
  const { data, error } = await supabase
    .from("domain_events")
    .insert({
      business_id: input.businessId,
      type: input.type,
      payload: input.payload ?? {},
      required_module: input.requiredModule ?? null,
    })
    .select()
    .single();
  if (error) throw error;
  if (input.immediate !== false) drainSoon(input.businessId);
  return data;
}
