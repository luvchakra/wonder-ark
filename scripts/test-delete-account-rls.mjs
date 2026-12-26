#!/usr/bin/env node
/**
 * DB test for deleting your own account (ARK-43, migration 20261226090000):
 *   - only the server may call it, never a signed-in session;
 *   - blocked while someone else works in a business only this person owns, and then nothing changed;
 *   - alone in a business: it is switched off (with its environments) and its records are kept;
 *   - another owner, or not an owner: the business carries on untouched;
 *   - the account, profile and memberships are gone, and other people's are not;
 *   - the last-owner rule still holds for everyone else, whoever deletes the user.
 */
import { join } from "node:path";
import { withTestDatabase } from "./lib/rls-test-harness.mjs";

const ROOT = new URL("..", import.meta.url).pathname;

const ids = ["d1", "d2", "d3", "d4", "d5"].map((n) => `99999999-9999-9999-9999-9999999999${n}`);
const [ANA, BEN, CAM, ZOE, DEE] = ids;

async function main() {
  await withTestDatabase({
    dbNamePrefix: "delete_account_test",
    migrationsDir: join(ROOT, "supabase", "migrations"),
    stubFile: join(ROOT, "supabase", "tests", "local-stub.sql"),
    testFn: async ({ psql, psqlAs, assertEqual, assertThrows }) => {
      psql(`insert into auth.users (id, email) values ${ids.map((id, i) => `('${id}', 'person${i}@example.com')`).join(", ")}`);
      const sr = (sql) => psql(`set local role service_role; ${sql}`);
      const accountOf = (user) => psql(`select account_id from core.account_members where user_id = '${user}'`);
      const create = (user, name, slug) =>
        psqlAs(user, `select core.create_business_with_address('${accountOf(user)}', '${name}', '${slug}', 'production')`);
      const join_ = (business, user, role) =>
        psql(`insert into core.business_members (business_id, user_id, role, role_id, status) values ('${business}', '${user}', '${role}', (select id from core.roles where business_id is null and key = '${role}'), 'active')`);
      const remove = (user) => sr(`select string_agg(name || ':' || outcome, ',' order by name) from core.delete_account('${user}')`);
      const status = (business) => psql(`select status || '|' || disabled_by_owner from core.businesses where id = '${business}'`);
      const exists = (user) => psql(`select count(*) from auth.users where id = '${user}'`);

      const solo = create(ANA, "Solo", "solo-co");
      const shared = create(ANA, "Shared", "shared-co");
      join_(shared, BEN, "viewer");
      sr(`insert into platform.admins (user_id) values ('${ZOE}')`);
      const soloTest = sr(`select platform.create_business_environment('${ZOE}', '${solo}', 'test')`);
      const party = psql(`insert into core.parties (business_id, name) values ('${solo}', 'Kept Customer') returning id`);

      console.log("Verifying who may call it...");
      assertThrows(() => psqlAs(ANA, `select * from core.delete_account('${ANA}')`), "not a signed-in session, even for itself");
      assertThrows(() => psqlAs(BEN, `select * from core.delete_account('${ANA}')`), "not for someone else");
      assertThrows(() => psqlAs(BEN, `select * from core.account_deletion_plan('${ANA}')`), "nor read what someone else belongs to");
      assertThrows(() => remove(ZOE), "a platform admin is refused");
      assertThrows(() => remove("99999999-9999-9999-9999-9999999999ff"), "an unknown account is refused");

      console.log("Verifying the only owner of a business with other people is stopped...");
      assertEqual(sr(`select string_agg(name || ':' || outcome, ',' order by name) from core.account_deletion_plan('${ANA}') where business_id in ('${solo}', '${shared}')`), "Shared:blocked,Solo:close", "the plan says why");
      assertThrows(() => remove(ANA), "blocked");
      assertEqual(exists(ANA), "1", "the account is still there");
      assertEqual(status(solo), "active|false", "and nothing was switched off");

      console.log("Verifying deletion once someone else owns it too...");
      psql(`update core.business_members set role = 'owner', role_id = (select id from core.roles where business_id is null and key = 'owner') where business_id = '${shared}' and user_id = '${BEN}'`);
      const account = accountOf(ANA);
      remove(ANA);
      assertEqual(exists(ANA), "0", "the account is gone");
      assertEqual(psql(`select (select count(*) from core.user_profiles where id = '${ANA}') + (select count(*) from core.business_members where user_id = '${ANA}') + (select count(*) from core.account_members where user_id = '${ANA}')`), "0", "with its profile and memberships");
      assertEqual(status(solo), "suspended|true", "the business only they were in is switched off");
      assertEqual(status(soloTest), "suspended|true", "and its environment");
      assertEqual(psql(`select count(*) from core.parties where id = '${party}'`), "1", "its records are kept");
      assertEqual(status(shared), "active|false", "the shared business carries on");
      assertEqual(psql(`select count(*) from core.audit_log where action = 'member.account_deleted' and business_id in ('${solo}', '${shared}')`), "2", "both histories say so");
      assertEqual(psql(`select name from core.accounts where id = '${account}'`), "Account", "the billing account no longer carries their name");
      assertEqual(psql(`select count(*) from core.account_members where account_id = '${account}' and user_id = '${BEN}'`), "0", "the other owner isn't let into the closed business");
      assertEqual(psqlAs(BEN, `select count(*) from core.businesses where id = '${solo}'`), "0", "and can't see it");

      console.log("Verifying the billing account passes on when it holds nothing private...");
      const joint = create(CAM, "Joint", "joint-co");
      join_(joint, BEN, "owner");
      const camAccount = accountOf(CAM);
      remove(CAM);
      assertEqual(psql(`select role from core.account_members where account_id = '${camAccount}' and user_id = '${BEN}'`), "owner", "the remaining owner takes it over");

      console.log("Verifying someone with no business...");
      const deeAccount = accountOf(DEE);
      remove(DEE);
      assertEqual(psql(`select count(*) from core.accounts where id = '${deeAccount}'`), "0", "nothing is left behind");

      console.log("Verifying the last-owner rule still holds...");
      assertThrows(() => psql(`delete from auth.users where id = '${BEN}'`), "the owner of a working business can't be deleted around it");
      assertThrows(() => psql(`delete from core.business_members where business_id = '${shared}' and user_id = '${BEN}'`), "nor lose the membership");
      psql(`update core.businesses set status = 'suspended' where id = '${shared}'`);
      assertThrows(() => psql(`delete from core.business_members where business_id = '${shared}' and user_id = '${BEN}'`), "not even while it is switched off, as long as the person exists");
    },
  });
  console.log("\nAll account deletion checks passed.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
