#!/usr/bin/env node
/**
 * A module switched off for the whole platform answers no direct request (ARK-35,
 * PLATFORM-P0-07.2). For every table in the module schemas, taken from the database itself:
 *   - disabled and maintenance: a licensed owner reads nothing and changes nothing;
 *   - read_only: they read as before and change nothing;
 *   - available again: everything is back, nothing was lost.
 */
import { join } from "node:path";
import { withTestDatabase } from "./lib/rls-test-harness.mjs";
import { ALICE, reached, seedTwoCustomers } from "./lib/two-customers.mjs";

const ROOT = new URL("..", import.meta.url).pathname;

/** Not module data: the account's own AI key, kept in discovery's schema for history. */
const EXEMPT = ["discovery.ai_provider_credentials"];

async function main() {
  await withTestDatabase({
    dbNamePrefix: "switched_off_test",
    migrationsDir: join(ROOT, "supabase", "migrations"),
    stubFile: join(ROOT, "supabase", "tests", "local-stub.sql"),
    testFn: async ({ psql, assertEqual }) => {
      seedTwoCustomers(psql);
      psql(`
        create table attack.seen (status text, tbl regclass, readable boolean, change text, removal text, copy text);
        create function attack.sees(p_user uuid, p_table regclass, p_at tid) returns boolean language plpgsql as $$
        declare v boolean;
        begin
          perform set_config('request.jwt.claim.sub', p_user::text, true);
          set local role authenticated;
          execute format('select exists (select 1 from %s where ctid = %L)', p_table, p_at) into v;
          reset role;
          return v;
        exception when insufficient_privilege then
          reset role;
          return false;
        end $$;`);
      const look = (status) => {
        psql(`update platform.modules set status = '${status}'`);
        psql(`
          insert into attack.seen
          select '${status}', r.tbl, attack.sees('${ALICE}', r.tbl, r.at),
            attack.try('${ALICE}', format('update %s set %2$I = %2$I where ctid = %3$L', r.tbl, cols.one, r.at)),
            attack.try('${ALICE}', format('delete from %s where ctid = %L', r.tbl, r.at)),
            attack.try('${ALICE}', format('insert into %1$s (%2$s) select %2$s from jsonb_populate_record(null::%1$s, %3$L)', r.tbl, cols.every,
              attack.row_json(r.tbl, r.at) || jsonb_build_object('id', gen_random_uuid())))
          from attack.row_of r join pg_class c on c.oid = r.tbl
          cross join lateral (
            select min(a.attname) filter (where a.attname in ('business_id', 'workspace_id')) as one, string_agg(quote_ident(a.attname), ',') as every
            from pg_attribute a where a.attrelid = r.tbl and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
          ) cols
          where r.who = 'alice' and c.relnamespace::regnamespace::text in ('discovery', 'inventory', 'fsm', 'crm', 'gst')
            and r.tbl::text <> all ('{${EXEMPT.join(",")}}'::text[])`);
      };
      psql(`create function attack.row_json(p_table regclass, p_at tid) returns jsonb language plpgsql as $$
        declare v jsonb; begin execute format('select to_jsonb(r) from %s r where ctid = %L', p_table, p_at) into v; return v; end $$;`);
      for (const status of ["available", "read_only", "maintenance", "disabled"]) look(status);

      const list = (where) => psql(`select coalesce(string_agg(tbl::text, ', ' order by tbl::text), '') from attack.seen where ${where}`);
      const writes = `(${reached("change")} or ${reached("removal")} or ${reached("copy")})`;
      const readable = Number(psql(`select count(*) from attack.seen where status = 'available' and readable`));
      const writable = Number(psql(`select count(*) from attack.seen where status = 'available' and ${writes}`));
      console.log(`  switched on: ${readable} tables readable, ${writable} writable`);
      assertEqual(readable > 100 && writable > 80, true, "the owner reaches the module tables while the modules are on");
      for (const status of ["disabled", "maintenance"]) {
        assertEqual(list(`status = '${status}' and readable`), "", `${status}: nothing can be read`);
      }
      for (const status of ["disabled", "maintenance", "read_only"]) {
        assertEqual(list(`status = '${status}' and ${writes}`), "", `${status}: nothing can be added, changed or deleted`);
      }
      assertEqual(
        list(`status = 'read_only' and not readable and tbl in (select tbl from attack.seen where status = 'available' and readable)`),
        "",
        "read_only: everything can still be read",
      );
      look("available");
      assertEqual(psql(`select count(*) from attack.seen where status = 'available' and readable`), String(2 * readable), "switched back on: everything is readable again");

      psql(`update platform.modules set status = case when module_key = 'gst' then 'disabled' else 'available' end`);
      assertEqual(
        psql(`set request.jwt.claim.sub = '${ALICE}'; select (select count(*) from core.licensed_business_ids('gst')) || '/' || (select count(*) from core.licensed_business_ids('crm'))`),
        "0/1",
        "switching one module off leaves the others alone",
      );
    },
  });
}

main().catch((error) => {
  console.error(error.stderr || error.message || error);
  process.exit(1);
});
