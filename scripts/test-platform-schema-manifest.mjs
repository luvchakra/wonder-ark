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

  // Comments don't change what a function does, and the usage dashboard's login only reads.
  const definition = psql("select pg_get_functiondef('core.user_business_ids()'::regprocedure)");
  psql(definition.replace("AS $function$", "AS $function$\n-- a comment\n"));
  assertEqual(psql("select prosrc like '%a comment%' from pg_proc where oid = 'core.user_business_ids()'::regprocedure"), "t", "(the comment is there)");
  assertEqual(diffNow().join(), "", "a comment inside a function is not a difference");
  psql(`do $do$ begin if not exists (select 1 from pg_roles where rolname = 'wonderapps_dashboard') then create role wonderapps_dashboard; end if; end $do$;
        create policy "wonderapps_dashboard_read" on core.payments for select to wonderapps_dashboard using (true)`);
  assertEqual(diffNow().join(), "", "the usage dashboard's read-only policy is not a difference");
  psql(`create policy "dashboard_write" on core.payments for update to wonderapps_dashboard using (true)`);
  assertEqual(diffNow().join(), 'policy "dashboard_write" on core.payments', "letting that login write is");
  psql(`drop policy "dashboard_write" on core.payments; create policy "dashboard_shared" on core.payments for select to wonderapps_dashboard, authenticated using (true)`);
  assertEqual(diffNow().join(), 'policy "dashboard_shared" on core.payments', "and so is sharing its policy with signed-in users");
  psql(`drop policy "dashboard_shared" on core.payments`);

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
