import { cache } from "react";
import { createClient } from "../db/server";
import { dayInZone, safeTimeZone } from "../lib/business-time";

/** The part of a Supabase client these reads need, so a job with no signed-in person can
 * pass its own service-role client for the `core` schema. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type CoreReader = { from(table: string): any };

async function readTimeZone(client: CoreReader, businessId: string): Promise<string> {
  const { data, error } = await client.from("business_settings").select("timezone").eq("business_id", businessId).maybeSingle();
  if (error) throw error;
  return safeTimeZone((data as { timezone?: string | null } | null)?.timezone);
}

const readOwnTimeZone = cache(async (businessId: string) => readTimeZone(await createClient({ schema: "core" }), businessId));

/** ARK-58: the business's own time zone (`core.business_settings.timezone`). */
export function getBusinessTimeZone(businessId: string, client?: CoreReader): Promise<string> {
  return client ? readTimeZone(client, businessId) : readOwnTimeZone(businessId);
}

/** ARK-58: today on the business's own calendar, as `YYYY-MM-DD`. */
export async function businessToday(businessId: string, client?: CoreReader): Promise<string> {
  return dayInZone(new Date(), await getBusinessTimeZone(businessId, client));
}
