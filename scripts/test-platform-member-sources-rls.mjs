#!/usr/bin/env node
/**
 * ARK-84 (20261226210000_platform_member_sources.sql, 20261226210100_wonderapps_dashboard_new_members.sql): where new members come from.
 *   - written once, only by the server, only for an account made in the last 24 hours;
 *   - someone a business invited is "share", whatever was sent;
 *   - the portal's role reads the totals and none of the tables behind them;
 *   - the totals leave out unconfirmed, deleted, admin, test, listed and demo-only accounts;
 *   - deleting the account deletes the record.
 */
import { join } from "node:path";
import { withTestDatabase } from "./lib/rls-test-harness.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const id = (n) => `99999999-9999-9999-9999-9999999984${String(n).padStart(2, "0")}`;
const [ANA, BEN, CAM, OLD, ZOE, NEW, GONE, QA, OWN, DEMO] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(id);

await withTestDatabase({
  dbNamePrefix: "platform_member_sources_test",
  migrationsDir: join(ROOT, "supabase", "migrations"),
  stubFile: join(ROOT, "supabase", "tests", "local-stub.sql"),
  testFn: async ({ psql, psqlAs, assertEqual, assertThrows }) => {
    const user = (uid, email, extra = "now(), now(), null") =>
      psql(`insert into auth.users (id, email, created_at, email_confirmed_at, deleted_at) values ('${uid}', '${email}', ${extra})`);
    user(ANA, "ana@people.in");
    user(BEN, "ben@people.in");
    user(CAM, "Cam@people.in");
    user(OLD, "old@people.in", "'2026-10-01 10:00+00', '2026-10-01 19:00+00', null"); // 00:30 the next day in India
    user(ZOE, "zoe@people.in");
    user(NEW, "new@people.in", "now(), null, null");
    user(GONE, "gone@people.in", "now(), now(), now()");
    user(QA, "own-test@people.in");
    user(DEMO, "demo@people.in");
    psql(`insert into wonderapps_dashboard.excluded_accounts (account_id, note) values ('${QA}', 'our own test account')`);
    user(OWN, "own@e2e.wonderark.test");
    psql(`set local role service_role; insert into platform.admins (user_id) values ('${ZOE}')`);

    const call = (uid, source, medium = "null", campaign = "null", landing = "'/'") =>
      `select platform.record_member_source('${uid}', ${source}, ${medium}, ${campaign}, ${landing})`;
    const save = (...args) => psql(`set local role service_role; ${call(...args)}`);
    const row = (uid) => psql(`select concat_ws('|', source, medium, campaign, landing) from platform.member_sources where user_id = '${uid}'`);
    const portal = (sql) => psql(`set local role wonderapps_dashboard; ${sql}`);

    console.log("Saving...");
    assertEqual(save(ANA, "'youtube'", "'video'", "'wa-p1'"), "t", "saved for a new account");
    assertEqual(save(ANA, "'google'"), "f", "a second visit doesn't replace it");
    assertEqual(row(ANA), "youtube|video|wa-p1|/", "the first record stays");
    assertEqual(save(OLD, "'google'"), "f", "not for an account older than a day");
    assertEqual(save(id(99), "'google'"), "f", "nor one that doesn't exist");
    assertEqual(save(BEN, "null", "null", "null", "null"), "f", "nothing is guessed when nothing was sent");
    assertThrows(() => save(BEN, "'tiktok'"), "a source not on the list is refused");
    assertThrows(() => save(BEN, "'x'", "'A B'"), "so is a bad medium");
    assertThrows(() => save(BEN, "'x'", "null", "'a@b.co'"), "a bad campaign");
    assertThrows(() => save(BEN, "'x'", "null", "null", "'/p/w/token'"), "and a page not on the list");

    console.log("Someone a business invited...");
    const business = psqlAs(OWN, `insert into core.businesses (account_id, name) select account_id, 'Inviter' from core.account_members where user_id = '${OWN}' returning id`);
    const invite = (email, status, expires) =>
      psql(`insert into core.business_invitations (business_id, email, role_id, invited_by, token_hash, status, expires_at)
            values ('${business}', '${email}', (select id from core.roles where business_id is null and key = 'viewer'), '${OWN}', encode(sha256('${email}'), 'hex'), '${status}', ${expires})`);
    invite("cam@people.in", "pending", "now() + interval '7 days'");
    invite("ben@people.in", "revoked", "now() + interval '7 days'");
    assertEqual(save(CAM, "'google'", "'cpc'", "'x'", "'/invite'"), "t", "saved");
    assertEqual(row(CAM), "share|/invite", "as share, without the tags");
    assertEqual(save(BEN, "'reddit'"), "t", "a withdrawn invitation");
    assertEqual(row(BEN), "reddit|/", "doesn't count");
    const demo = psqlAs(DEMO, `select core.create_business_with_address(account_id, 'Demo', 'demo-only-co', 'production') from core.account_members where user_id = '${DEMO}'`);
    psql(`insert into core.demo_seed_batches (business_id, target_user_id, requested_by) values ('${demo}', '${DEMO}', '${ZOE}')`);
    for (const uid of [NEW, GONE, QA, ZOE, DEMO]) save(uid, "'direct'");

    console.log("Who may touch it...");
    for (const role of ["anon", "authenticated", "wonderapps_dashboard"]) {
      const as = (sql) => psql(`set local role ${role}; set local request.jwt.claim.sub = '${ANA}'; ${sql}`);
      assertThrows(() => as("select * from platform.member_sources"), `${role} can't read the records`);
      assertThrows(() => as(call(ANA, "'google'")), `${role} can't save one`);
    }
    assertThrows(() => psqlAs(ANA, "select * from wonderapps_dashboard.new_members_by_source"), "a signed-in user can't read the totals");
    assertThrows(() => portal("select * from auth.users"), "the portal can't read the accounts");
    assertThrows(() => portal("select * from wonderapps_dashboard.excluded_accounts"), "nor the list of accounts left out");
    for (const change of ["update platform.member_sources set source = 'x'", "delete from platform.member_sources"]) {
      assertThrows(() => psql(`set local role service_role; ${change}`), `the server can't ${change.split(" ")[0]} records`);
    }

    console.log("The totals...");
    const today = psql("select (now() at time zone 'Asia/Kolkata')::date");
    assertEqual(
      portal("select string_agg(concat_ws(',', day, source, medium, campaign, landing, members), ' ' order by day, source) from wonderapps_dashboard.new_members_by_source"),
      `2026-10-02,unknown,,,,1 ${today},reddit,,,/,1 ${today},share,,,/invite,1 ${today},youtube,video,wa-p1,/,1`,
      "one row per combination, India dates, without unconfirmed, deleted, admin, test, listed and demo-only accounts",
    );
    assertEqual(
      psql("select string_agg(column_name || ':' || data_type, ',' order by ordinal_position) from information_schema.columns where table_schema = 'wonderapps_dashboard' and table_name = 'new_members_by_source'"),
      "day:date,source:text,medium:text,campaign:text,landing:text,members:integer",
      "the columns the portal expects",
    );

    psqlAs(DEMO, `select core.create_business_with_address(account_id, 'Real', 'real-co', 'production') from core.account_members where user_id = '${DEMO}'`);
    assertEqual(portal("select sum(members) from wonderapps_dashboard.new_members_by_source where source = 'direct'"), "1", "someone with a real business besides the demo counts");

    console.log("Deleting the account...");
    psql(`set local role service_role; select core.delete_account('${ANA}')`);
    assertEqual(row(ANA), "", "deletes the record");
    assertEqual(portal("select count(*) from wonderapps_dashboard.new_members_by_source where source = 'youtube'"), "0", "and the member leaves the totals");
    console.log("\nAll member source checks passed.");
  },
});
