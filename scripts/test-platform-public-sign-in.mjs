#!/usr/bin/env node
/**
 * PLATFORM-P1-21.1 (20261228160000_platform_public_sign_in.sql): while the switch is off, the
 * database itself refuses new accounts and new sessions, except a platform admin's.
 */
import { join } from "node:path";
import { withTestDatabase } from "./lib/rls-test-harness.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const USER = "99999999-9999-9999-9999-99999999fc01"; // a customer
const ZOE = "99999999-9999-9999-9999-99999999fc02"; // platform superadmin
const EX = "99999999-9999-9999-9999-99999999fc03"; // an admin whose access was taken away

const signIn = (user) => `insert into auth.sessions (user_id) values ('${user}')`;
const signUp = (n) => `insert into auth.users (email) values ('new-${n}@example.com')`;

await withTestDatabase({
  dbNamePrefix: "platform_public_sign_in_test",
  migrationsDir: join(ROOT, "supabase", "migrations"),
  stubFile: join(ROOT, "supabase", "tests", "local-stub.sql"),
  testFn: async ({ psql, psqlAs, assertEqual, assertThrows }) => {
    psql(`insert into auth.users (id, email) values ('${USER}', 'u-fc@example.com'), ('${ZOE}', 'z-fc@example.com'), ('${EX}', 'x-fc@example.com')`);
    psql(`insert into platform.admins (user_id, revoked_at) values ('${ZOE}', null), ('${EX}', now())`);

    console.log("No switch saved: nothing changes...");
    psql(signUp(1));
    psql(signIn(USER));
    psql(`delete from auth.sessions`);

    console.log("Off...");
    const flag = psqlAs(ZOE, `select id from platform.create_feature_flag('public_sign_in', null, false, null, null, 'global', null, null, null, 'not yet')`);
    const set = (enabled, from = "null", to = "null") =>
      psqlAs(ZOE, `select platform.update_feature_flag('${flag}', null, ${enabled}, ${from}, ${to}, 'test')`);
    assertThrows(() => psql(signUp(2)), "a new account is refused");
    assertThrows(() => psql(signIn(USER)), "a customer's sign-in is refused");
    assertThrows(() => psql(signIn(EX)), "a former admin's sign-in is refused");
    psql(signIn(ZOE));
    assertEqual(psql(`select count(*) from auth.sessions where user_id = '${ZOE}'`), "1", "a platform admin still signs in");
    assertThrows(() => psqlAs(USER, `select platform.update_feature_flag('${flag}', null, true, null, null, 'let me in')`), "a customer can't open it");
    assertThrows(() => psqlAs(USER, `select platform.public_sign_in_closed()`), "the check isn't callable from outside");

    console.log("Someone already signed in...");
    psql(`alter table auth.sessions disable trigger refuse_session_while_closed`);
    psql(`insert into auth.sessions (user_id, created_at, refreshed_at) values ('${USER}', now() - interval '9 days', (now() - interval '3 hours') at time zone 'UTC')`);
    psql(`alter table auth.sessions enable trigger refuse_session_while_closed`);
    assertThrows(() => psql(signIn(USER)), "a session not used for hours opens nothing");
    psql(`update auth.sessions set refreshed_at = (now() - interval '50 minutes') at time zone 'UTC' where user_id = '${USER}'`);
    psql(signIn(USER));
    assertEqual(psql(`select count(*) from auth.sessions where user_id = '${USER}'`), "2", "a session in use lets them confirm their password");
    psql(`delete from auth.sessions where user_id = '${USER}'`);

    console.log("A window that hasn't started, or is over, is closed...");
    set("true", "now() + interval '1 day'");
    assertThrows(() => psql(signIn(USER)), "not open yet");
    set("true", "null", "now() - interval '1 day'");
    assertThrows(() => psql(signIn(USER)), "no longer open");

    console.log("On...");
    set("true");
    psql(signUp(3));
    psql(signIn(USER));
    assertEqual(psql(`select count(*) from auth.sessions where user_id = '${USER}'`), "1", "everyone signs in again");
  },
});
