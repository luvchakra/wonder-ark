#!/usr/bin/env node
/**
 * PLATFORM-P1-15.1: schema-manifest.json is up to date with the migrations, the snapshot
 * notices the kinds of drift that have really happened, and only the service role may read it.
 */
import { differences, readManifest, SNAPSHOT_SQL, withMigratedDatabase } from "./build-schema-manifest.mjs";

await withMigratedDatabase(async ({ psql, psqlAs, assertEqual, assertThrows }) => {
  const expected = readManifest();
  const diffNow = () => differences(expected, JSON.parse(psql(SNAPSHOT_SQL)));

  const stale = diffNow();
  if (stale.length > 0) {
    throw new Error(`schema-manifest.json is out of date. Run \`npm run build:schema-manifest\` and commit it.\n${stale.slice(0, 20).join("\n")}`);
  }
  console.log("  ok: the manifest matches the migrations");

  console.log("Each change below is one a forgotten migration would leave behind...");
  psql(`create or replace function core.user_business_ids() returns setof uuid language sql stable security definer set search_path = core
        as $f$ select id from core.businesses $f$`);
  assertEqual(diffNow().join(), "function core.user_business_ids()", "a changed function body is noticed");
  psql("alter table core.payments drop column notes cascade");
  assertEqual(diffNow().includes("table core.payments"), "true", "a missing column is noticed");
  psql(`create policy "leftover" on core.payments for delete using (true)`);
  assertEqual(diffNow().includes('policy "leftover" on core.payments'), "true", "a policy the code doesn't have is noticed");
  psql("grant delete on core.payments to authenticated");
  assertEqual(diffNow().includes("access to core.payments"), "true", "a revoke that never ran is noticed");

  const user = "11111111-1111-1111-1111-111111111111";
  assertThrows(() => psqlAs(user, SNAPSHOT_SQL), "a signed-in user can't read the structure");
  assertThrows(() => psql(`set role anon; ${SNAPSHOT_SQL}`), "a signed-out visitor can't either");
  assertEqual(psql(`set role service_role; select count(*) > 0 from jsonb_object_keys(platform.schema_snapshot())`), "t", "the service role can");
});
console.log("\nAll schema manifest checks passed.");
