#!/usr/bin/env node
/**
 * No record can be linked to another customer's record (ARK-33, SEC-2).
 *
 * A foreign key only proves that the linked record exists, not whose it is. The links come
 * from the database itself (every foreign key between two tables that carry a tenant), so a
 * new table is attacked without anyone adding it here. For each one, Alice, who owns
 * business A, takes one of her own rows and points it at Bob's record, once by adding a row
 * and once by changing one. Both have to be refused.
 *
 * A refusal only counts if the same write with her own record is not refused, so a write
 * that merely failed for another reason can't pass as protection.
 *
 * When this fails for a new link, add the column to a same-tenant trigger:
 *   core.enforce_same_customer_links('column', 'schema.parent') or
 *   discovery.enforce_same_customer_links('column', 'schema.parent').
 * See supabase/migrations/20261224190100_same_customer_links.sql.
 */
import { join } from "node:path";
import { withTestDatabase } from "./lib/rls-test-harness.mjs";
import { OWNERSHIP, reached, seedTwoCustomers } from "./lib/two-customers.mjs";

const ROOT = new URL("..", import.meta.url).pathname;

const ATTACK = `
create table attack.result as
with l as (
  select l.*, mine.at as mine, own.id as own, theirs.id as theirs, alice.user_id as alice,
    (select string_agg(quote_ident(a.attname), ',') from pg_attribute a
     where a.attrelid = l.child and a.attnum > 0 and not a.attisdropped and a.attgenerated = '') as cols
  from attack.links l
  join attack.tenant alice on alice.who = 'alice'
  join attack.row_of mine on mine.who = 'alice' and mine.tbl = l.child
  join attack.row_of own on own.who = 'alice' and own.tbl = l.parent
  join attack.row_of theirs on theirs.who = 'bob' and theirs.tbl = l.parent
),
tried as (
  select child, col, parent, op.name as op,
    attack.try(alice, replace(op.sql, '$TARGET$', own::text)) as own_result,
    attack.try(alice, replace(op.sql, '$TARGET$', theirs::text)) as their_result
  from l cross join lateral (values
    ('add', format('insert into %1$s (%2$s) select %2$s from jsonb_populate_record(null::%1$s, (select to_jsonb(r) from %1$s r where ctid = %3$L::tid) || jsonb_build_object(''id'', gen_random_uuid()) || jsonb_build_object(%4$L, ''$TARGET$''))', child, cols, mine, col)),
    ('change', format('update %s set %I = ''$TARGET$'' where ctid = %L::tid', child, col, mine))
  ) op(name, sql)
)
select * from tried;
`;

async function main() {
  await withTestDatabase({
    dbNamePrefix: "linked_records_test",
    migrationsDir: join(ROOT, "supabase", "migrations"),
    stubFile: join(ROOT, "supabase", "tests", "local-stub.sql"),
    testFn: async ({ psql, assertEqual }) => {
      seedTwoCustomers(psql);
      psql(ATTACK);

      const problems = psql(`
        select op || ' ' || child || '.' || col || ' -> ' || parent || ': ' || their_result from attack.result
        where ${reached("their_result")}
        order by 1`);
      for (const line of problems.split("\n").filter(Boolean)) console.log(`  PROBLEM ${line}`);
      const unproven = psql(`
        select op || ' ' || child || '.' || col || ': own ' || own_result || ' / theirs ' || their_result from attack.result
        where not ${reached("own_result")} and own_result !~ '^(42501|refused)'
          and not (their_result ~ ${OWNERSHIP} and own_result !~ ${OWNERSHIP}) order by 1`);
      for (const line of unproven.split("\n").filter(Boolean)) console.log(`  UNPROVEN ${line}`);
      const total = psql(`select count(*) from (select distinct child, col from attack.result) x`);
      const writable = psql(`select count(*) from attack.result where ${reached("own_result")}`);
      console.log(`  ${total} links between tenant tables, ${writable} direct writes a customer can make`);
      assertEqual(Number(writable) > 200, true, "the attack reached the tables");
      assertEqual(unproven, "", "every write with the customer's own record ends clearly");
      assertEqual(problems, "", "no record can be linked to another customer's record");
    },
  });
}

main().catch((error) => {
  console.error(error.stderr || error.message || error);
  process.exit(1);
});
