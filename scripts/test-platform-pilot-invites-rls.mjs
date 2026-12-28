#!/usr/bin/env node
/** PLATFORM-P1-21.3 (20261228160200_platform_pilot_invites.sql): while sign-in is closed, only
 * someone let in with a working link gets an account or a session, and they keep it. */
import { createHash } from "node:crypto";
import { join } from "node:path";
import { withTestDatabase } from "./lib/rls-test-harness.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const ZOE = "99999999-9999-9999-9999-99999999fe01"; // platform superadmin
const OLD = "99999999-9999-9999-9999-99999999fe02"; // had an account before it closed
const hash = (token) => createHash("sha256").update(token).digest("hex");
const server = (sql) => `set local role service_role; ${sql}`;
const admit = (token, email) => server(`select platform.admit_pilot('${hash(token)}', '${email}')`);
const signUp = (email) => `insert into auth.users (email) values ('${email}') returning id`;
const signIn = (user) => `insert into auth.sessions (user_id) values ('${user}')`;

await withTestDatabase({
  dbNamePrefix: "platform_pilot_invites_test",
  migrationsDir: join(ROOT, "supabase", "migrations"),
  stubFile: join(ROOT, "supabase", "tests", "local-stub.sql"),
  testFn: async ({ psql, psqlAs, assertEqual, assertThrows }) => {
    psql(`insert into auth.users (id, email) values ('${ZOE}', 'z-fe@example.com'), ('${OLD}', 'Old-fe@example.com')`);
    psql(`insert into platform.admins (user_id) values ('${ZOE}')`);
    psql(`insert into platform.feature_flags (feature_key, enabled) values ('public_sign_in', false)`);
    const create = (token, max = "null", until = "null", as = ZOE) =>
      psqlAs(as, `select platform.create_pilot_invite('${hash(token)}', 'For ${token}', ${max}, ${until})`);
    const pilots = () => psql(`select count(*) from platform.pilot_users`);

    console.log("Who can make and read links...");
    assertThrows(() => create("x", "null", "null", OLD), "a customer can't make one");
    assertThrows(() => create("x", "null", "now() - interval '1 day'"), "one that is already over is refused");
    assertThrows(() => create("x", "0"), "so is a limit of nobody");
    const open = create("open");
    const two = create("two", "2");
    assertThrows(() => psqlAs(OLD, `select platform.revoke_pilot_invite('${open}')`), "a customer can't switch one off");
    for (const table of ["pilot_invites", "pilot_users", "pilot_admissions"]) {
      assertThrows(() => psqlAs(ZOE, `select * from platform.${table}`), `${table} is closed to signed-in users`);
      assertThrows(() => psql(`set local role anon; select * from platform.${table}`), `${table} is closed to visitors`);
    }
    for (const call of [`admit_pilot('${hash("open")}', 'a@b.com')`, `is_pilot_email('a@b.com')`, `is_pilot_invite_open('${hash("open")}')`, `claim_pilot_place('${OLD}', 'a@b.com')`]) {
      assertThrows(() => psqlAs(OLD, `select platform.${call}`), `a customer can't call ${call.split("(")[0]}`);
      assertThrows(() => psql(`set local role anon; select platform.${call}`), `nor can a visitor`);
    }

    console.log("Signing up...");
    assertThrows(() => psql(signUp("nobody@example.com")), "no link, no account");
    assertEqual(psql(admit("made-up", "ann@example.com")), "f", "a made-up link admits nobody");
    assertThrows(() => psql(signUp("ann@example.com")), "and holds no place");
    assertEqual(psql(admit("open", " Ann@Example.com ")), "t", "a real link admits");
    assertThrows(() => psql(signUp("ben@example.com")), "only the address it was used for");
    const ann = psql(signUp("ann@example.com"));
    assertEqual(psqlAs(ann, `select platform.is_pilot()`), "t", "she is a pilot user");
    assertEqual(psqlAs(OLD, `select platform.is_pilot()`), "f", "and nobody else is");
    psql(signIn(ann));
    psql(`delete from auth.sessions`);
    psql(signIn(ann));
    assertEqual(psql(`select count(*) from auth.sessions where user_id = '${ann}'`), "1", "and signs in again later");
    assertEqual(psql(server(`select uses from platform.pilot_invites where id = '${open}'`)), "1", "counted once");
    assertEqual(psql(server(`select platform.is_pilot_email('ANN@example.com')`)), "t", "the server knows the address");

    console.log("Someone who already had an account...");
    assertThrows(() => psql(signIn(OLD)), "is refused without a link");
    psql(admit("open", "old-fe@example.com"));
    psql(signIn(OLD));
    assertEqual(pilots(), "2", "becomes a pilot user by signing in with one");

    console.log("Limits...");
    for (const n of [1, 2, 3]) assertEqual(psql(admit("two", `t${n}@example.com`)), "t", `place ${n} is held while there is room`);
    psql(signUp("t1@example.com"));
    psql(signUp("t2@example.com"));
    assertThrows(() => psql(signUp("t3@example.com")), "a third account over a limit of two is refused");
    assertEqual(psql(admit("two", "t4@example.com")), "f", "and the link is full");
    psql(`delete from auth.users where email = 't1@example.com'`);
    assertEqual(psql(admit("two", "t4@example.com")), "f", "deleting an account doesn't free its place");

    psql(admit("open", "late@example.com"));
    psql(`update platform.pilot_admissions set expires_at = now() - interval '1 minute'`);
    assertThrows(() => psql(signUp("late@example.com")), "a held place lasts an hour");
    create("dated", "null", "now() + interval '1 day'");
    psql(admit("dated", "dated@example.com"));
    psql(`update platform.pilot_invites set expires_at = now() - interval '1 minute' where token_hash = '${hash("dated")}'`);
    assertThrows(() => psql(signUp("dated@example.com")), "the end date counts even with a place held");

    console.log("Switched off...");
    psql(admit("open", "cat@example.com"));
    psqlAs(ZOE, `select platform.revoke_pilot_invite('${open}')`);
    assertThrows(() => psql(signUp("cat@example.com")), "nobody new gets in, even with a place held");
    assertEqual(psql(admit("open", "dan@example.com")), "f", "or by opening it again");
    psql(signIn(ann));
    assertEqual(psql(`select count(*) from auth.sessions where user_id = '${ann}'`), "2", "people who joined keep their access");
    psql(`select 1 from platform.pilot_invites where id = '${two}'`);

    console.log("Once sign-in is open...");
    psql(`update platform.feature_flags set enabled = true where feature_key = 'public_sign_in'`);
    const before = pilots();
    psql(signUp("anyone@example.com"));
    assertEqual(pilots(), before, "an ordinary sign-up isn't a pilot user");
    create("still");
    psql(admit("still", "eve@example.com"));
    psql(signUp("eve@example.com"));
    assertEqual(pilots(), String(Number(before) + 1), "and a link still marks one");
  },
});
