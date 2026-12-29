#!/usr/bin/env node
/**
 * ARK-84 (20261229030000_wonderapps_dashboard_users_list.sql): the accounts on the WonderApps portal's Users page.
 *   - one row per real account, with the ten columns the portal expects;
 *   - our own, test and deleted accounts are out, and so are other people's demo businesses;
 *   - nothing secret and nothing people wrote is in it;
 *   - only the portal's role reads it, and none of the tables behind it.
 */
import { join } from "node:path";
import { withTestDatabase } from "./lib/rls-test-harness.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const id = (n) => `99999999-9999-9999-9999-9999999985${String(n).padStart(2, "0")}`;
const [ANA, BEN, NEW, GONE, QA, ADMIN, LISTED] = [1, 2, 3, 4, 5, 6, 7].map(id);

await withTestDatabase({
  dbNamePrefix: "platform_users_list_test",
  migrationsDir: join(ROOT, "supabase", "migrations"),
  stubFile: join(ROOT, "supabase", "tests", "local-stub.sql"),
  testFn: async ({ psql, psqlAs, assertEqual, assertThrows }) => {
    const user = (uid, email, more = {}) => {
      const row = { id: uid, email, created_at: "2026-12-01 10:00+00", email_confirmed_at: "2026-12-01 10:05+00", ...more };
      psql(`insert into auth.users (${Object.keys(row).join(", ")}) values (${Object.values(row).map((v) => (v === null ? "null" : `'${v}'`)).join(", ")})`);
    };
    user(ANA, "ana@people.in", {
      raw_user_meta_data: '{"full_name":"Ana Example"}',
      raw_app_meta_data: '{"provider":"email","providers":["google","email"]}',
      last_sign_in_at: "2026-12-02 10:00+00",
    });
    user(BEN, "ben@people.in", { last_sign_in_at: "2026-12-03 10:00+00", banned_until: "2099-01-01" });
    user(NEW, "new@people.in", { email_confirmed_at: null });
    user(GONE, "gone@people.in", { deleted_at: "2026-12-05" });
    user(QA, "qa@e2e.wonderark.test");
    user(ADMIN, "admin@people.in");
    user(LISTED, "listed@people.in");
    psql(`set local role service_role; insert into platform.admins (user_id) values ('${ADMIN}')`);
    psql(`insert into wonderapps_dashboard.excluded_accounts (account_id) values ('${LISTED}')`);

    const portal = (sql) => psql(`set local role wonderapps_dashboard; ${sql}`);
    const field = (uid, column) => portal(`select ${column} from wonderapps_dashboard.users_list where id = '${uid}'`);
    const detail = (uid, label) => field(uid, `details ->> '${label}'`);
    const newBusiness = (uid, name) =>
      psqlAs(uid, `select core.create_business_with_address(account_id, '${name}', '${name.toLowerCase()}-list-co', 'production') from core.account_members where user_id = '${uid}'`);

    console.log("Who is in it...");
    assertEqual(portal("select string_agg(id, ',' order by id) from wonderapps_dashboard.users_list"), [ANA, BEN, NEW].join(","), "real accounts only, without deleted, test, admin and listed ones");
    assertEqual(
      psql("select string_agg(column_name || ':' || data_type, ',' order by ordinal_position) from information_schema.columns where table_schema = 'wonderapps_dashboard' and table_name = 'users_list'"),
      "id:text,name:text,email:text,joined_at:timestamp with time zone,last_seen_at:timestamp with time zone,sign_in_method:text,source:text,plan:text,status:text,details:jsonb",
      "the ten columns the portal expects",
    );

    console.log("What it says...");
    const [shop, , demo] = ["Shop", "Second", "Demo"].map((name) => newBusiness(ANA, name));
    psql(`insert into core.demo_seed_batches (business_id, target_user_id, requested_by) values ('${demo}', '${ANA}', '${ADMIN}')`);
    psql(`insert into core.business_members (business_id, user_id, role, status) values ('${shop}', '${BEN}', 'viewer', 'active'), ('${shop}', '${NEW}', 'viewer', 'removed')`);
    psql(`set local role service_role; select platform.record_member_source('${ANA}', 'google', null, null, '/')`);
    const party = psql(`insert into core.parties (business_id, name) values ('${shop}', 'Private customer') returning id`);
    for (const type of ["invoice", "invoice", "estimate", "sales_order"]) {
      psql(`insert into core.documents (business_id, doc_type, source_module, party_id, doc_date, notes, created_by) values ('${shop}', '${type}', 'inventory', '${party}', '2026-12-02', 'Private note', '${ANA}')`);
    }
    psql(`insert into auth.sessions (user_id, refreshed_at) values ('${ANA}', '2098-01-01 09:00'), ('${ANA}', '2026-12-02 09:00')`);
    psql(`insert into platform.user_feedback (user_id, business_id, message) values ('${ANA}', '${shop}', 'Private message')`);

    assertEqual(portal("select count(*) || ',' || count(distinct id) from wonderapps_dashboard.users_list"), "3,3", "still one row per account, with several businesses, sessions and documents");
    assertEqual(field(ANA, "concat_ws('|', name, email, joined_at at time zone 'UTC', sign_in_method, status)"), "Ana Example|ana@people.in|2026-12-01 10:00:00|email, google|active", "name, address, join date, sign-in methods and status");
    assertEqual(field(ANA, "last_seen_at at time zone 'UTC'"), "2098-01-01 09:00:00", "last seen is the latest visit");
    assertEqual(field(BEN, "last_seen_at at time zone 'UTC'"), "2026-12-03 10:00:00", "or the last sign-in");
    assertEqual(field(NEW, "num_nulls(name, last_seen_at, sign_in_method, plan) || ' ' || source"), "4 unknown", "empty, never made up, where nothing is stored");
    assertEqual(field(ANA, "plan"), psql(`select p.name from core.business_settings s join platform.plans p on p.key = s.plan where s.business_id = '${shop}'`), "the plan's name");
    assertEqual([field(BEN, "status"), field(NEW, "status")], "blocked,email not confirmed", "blocked and unconfirmed accounts say so");
    assertEqual(detail(ANA, "Business name"), "Second, Shop", "their businesses, without the demo one");
    assertEqual([detail(ANA, "Businesses"), detail(ANA, "Members in business"), detail(NEW, "Businesses")], "2,2,0", "how many, and how many people; a removed member is in none");
    assertEqual(["Invoices made", "Estimates made", "Other sales and purchase documents", "Feedback sent"].map((l) => detail(ANA, l)), "2,1,1,1", "counts of what they made");
    assertEqual(detail(BEN, "Invoices made"), "0", "a colleague's documents aren't theirs");
    assertEqual(detail(ANA, "Role") !== "" && detail(BEN, "Role") !== "", true, "their role");

    console.log("What it never says...");
    assertEqual(portal("select count(*) from wonderapps_dashboard.users_list, jsonb_each(details) d where jsonb_typeof(d.value) in ('object', 'array', 'null')"), "0", "details are flat");
    assertEqual(portal("select count(*) from wonderapps_dashboard.users_list, jsonb_object_keys(details) k where k ~* '(password|token|secret|hash|code|link|card|address|\\mip\\M|\\mkey)'"), "0", "no label for anything secret");
    assertEqual(portal("select count(*) from wonderapps_dashboard.users_list l where l::text ~ 'Private'"), "0", "nothing people wrote, and nobody's customers");

    console.log("Who can read it...");
    for (const role of ["anon", "authenticated", "service_role"]) {
      assertThrows(() => psql(`set local role ${role}; select id from wonderapps_dashboard.users_list`), `${role} can't`);
    }
    for (const table of ["auth.users", "auth.sessions", "core.user_profiles", "core.business_members", "platform.member_sources"]) {
      assertThrows(() => portal(`select * from ${table}`), `the portal can't read ${table}`);
    }
    assertThrows(() => portal(`delete from wonderapps_dashboard.users_list`), "nor change anything through it");
    console.log("\nAll users list checks passed.");
  },
});
