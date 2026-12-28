#!/usr/bin/env node
/** PLATFORM-P1-21.2 (20261228160100_platform_waitlist.sql): only the server adds to, reads or
 * removes from the waitlist; joining twice looks the same as once; the form has an hourly cap. */
import { join } from "node:path";
import { withTestDatabase } from "./lib/rls-test-harness.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const USER = "99999999-9999-9999-9999-99999999fd01";
const server = (sql) => `set local role service_role; ${sql}`;
const joinList = (email) => `select platform.join_waitlist('${email}')`;

await withTestDatabase({
  dbNamePrefix: "platform_waitlist_test",
  migrationsDir: join(ROOT, "supabase", "migrations"),
  stubFile: join(ROOT, "supabase", "tests", "local-stub.sql"),
  testFn: async ({ psql, psqlAs, assertEqual, assertThrows }) => {
    psql(`insert into auth.users (id, email) values ('${USER}', 'u-fd@example.com')`);
    psql(`insert into platform.admins (user_id) values ('${USER}')`);

    assertEqual(psql(server(joinList(" Asha@Example.com "))), "t", "a new address joins");
    assertEqual(psql(server(joinList("asha@example.com"))), "t", "the same address again gets the same answer");
    assertEqual(psql(server(`select string_agg(email, ',') from platform.waitlist`)), "asha@example.com", "and is kept once, tidied");
    assertThrows(() => psql(server(joinList("nonsense"))), "something that isn't an address is refused");

    for (const [who, as] of [["a signed-in user, even a superadmin,", (sql) => psqlAs(USER, sql)], ["a visitor", (sql) => psql(`set local role anon; ${sql}`)]]) {
      assertThrows(() => as(`select * from platform.waitlist`), `${who} can't read the list directly`);
      assertThrows(() => as(joinList("x@example.com")), `${who} can't skip the form`);
      assertThrows(() => as(`delete from platform.waitlist`), `${who} can't clear the list`);
    }

    psql(server(`delete from platform.waitlist where email = 'asha@example.com'`));
    psql(`insert into platform.waitlist (email) select 'n' || n || '@example.com' from generate_series(1, 500) n`);
    assertEqual(psql(server(joinList("late@example.com"))), "f", "500 in an hour is the limit");
    assertEqual(psql(server(joinList("n1@example.com"))), "f", "which doesn't tell who is on the list");
    psql(`update platform.waitlist set created_at = now() - interval '2 hours'`);
    assertEqual(psql(server(joinList("late@example.com"))), "t", "and it opens again");
  },
});
