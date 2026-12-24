import type { createAdminClient } from "../db/admin";
import manifest from "./schema-manifest.json";

/**
 * PLATFORM-P1-15.1: does the live database match the code? Migrations are applied by hand,
 * so one can be merged and never applied, and nothing else would say so.
 *
 * `schema-manifest.json` is what `platform.schema_snapshot()` returns on a database built
 * from every migration (`npm run build:schema-manifest`; a DB test fails when it is stale).
 * The live database answers the same function, and any difference is named here.
 */
export type SchemaCheck = {
  /** One line per difference, such as "function core.void_payment(...): missing". */
  problems: string[];
  /** Why the comparison couldn't be made; null when it was. */
  error: string | null;
};

type Snapshot = Record<string, string>;

/** Things that act by themselves: one the code doesn't know about can open or block access. */
const REPORT_WHEN_EXTRA = /^(policy|trigger|function) /;

export function compareSchema(expected: Snapshot, live: Snapshot): string[] {
  const problems: string[] = [];
  for (const [name, fingerprint] of Object.entries(expected)) {
    if (!(name in live)) problems.push(`${name}: missing`);
    else if (live[name] !== fingerprint) problems.push(`${name}: different`);
  }
  for (const name of Object.keys(live)) {
    if (!(name in expected) && REPORT_WHEN_EXTRA.test(name)) problems.push(`${name}: not in the code`);
  }
  return problems.sort();
}

export async function checkSchema(platform: ReturnType<typeof createAdminClient>): Promise<SchemaCheck> {
  const { data, error } = await platform.rpc("schema_snapshot");
  // The check itself arrives by migration, so a database without it is behind the code.
  if (error?.code === "PGRST202") return { problems: ["function platform.schema_snapshot(): missing"], error: null };
  if (error) return { problems: [], error: error.message };
  if (!data || typeof data !== "object") return { problems: [], error: "The database returned no structure to compare." };
  return { problems: compareSchema(manifest as Snapshot, data as Snapshot), error: null };
}
