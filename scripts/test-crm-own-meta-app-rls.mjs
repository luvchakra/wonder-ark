#!/usr/bin/env node
/**
 * CRM-META-APP-01 (migration 20261224130000): a business's own Meta App Secret on its
 * WhatsApp connection and its Instagram/Messenger accounts -- tenant isolation, permission
 * and licence gating of the new columns, with only the grants the migrations issue on them.
 */
import { join } from "node:path";
import { withTestDatabase } from "./lib/rls-test-harness.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const ALICE = "99999999-9999-9999-9999-99999999ad01"; // owner, Alice Co
const BOB = "99999999-9999-9999-9999-99999999ad02"; // owner, Bob Co
const CAROL = "99999999-9999-9999-9999-99999999ad03"; // viewer, Alice Co

async function main() {
  await withTestDatabase({
    dbNamePrefix: "crm_own_meta_app_test",
    migrationsDir: join(ROOT, "supabase", "migrations"),
    stubFile: join(ROOT, "supabase", "tests", "local-stub.sql"),
    testFn: async ({ psql, psqlAs, assertEqual, assertThrows }) => {
      psql(`
        insert into auth.users (id, email) values
          ('${ALICE}', 'alice-meta@example.com'), ('${BOB}', 'bob-meta@example.com'), ('${CAROL}', 'carol-meta@example.com');
        grant usage on schema core to authenticated;
        grant select, insert, update, delete on all tables in schema core to authenticated;
        grant usage on schema crm to authenticated;
      `);
      const business = (user, name) =>
        psql(`insert into core.businesses (account_id, name) select account_id, '${name}' from core.account_members where user_id = '${user}' returning id;`);
      const alice = business(ALICE, "Alice Co");
      const bob = business(BOB, "Bob Co");
      psql(`
        insert into core.business_members (business_id, user_id, role) values ('${alice}', '${CAROL}', 'viewer') on conflict do nothing;
        insert into core.licenses (account_id, business_id, module_key, status)
        select account_id, id, 'crm', 'active' from core.businesses where id in ('${alice}', '${bob}');
      `);
      const channel = psql(`insert into crm.channels (business_id, kind, name) values ('${alice}', 'social', 'Instagram') returning id;`);

      const tables = {
        channel_connection: `insert into crm.channel_connection (business_id, channel, provider, external_account_id) values ('${alice}', 'whatsapp', 'whatsapp_cloud_api', 'pn-1') returning id`,
        channel_accounts: `insert into crm.channel_accounts (business_id, channel_id, provider, external_account_id, access_token_encrypted) values ('${alice}', '${channel}', 'instagram', 'ig-1', 'enc') returning id`,
      };
      for (const [table, insert] of Object.entries(tables)) {
        console.log(`crm.${table}...`);
        const id = psqlAs(ALICE, insert);
        const set = (value) => `update crm.${table} set app_secret_encrypted = '${value}' where id = '${id}' returning has_app_secret`;
        assertEqual(psqlAs(ALICE, `select has_app_secret from crm.${table} where id = '${id}'`), "f", "starts without a secret");
        assertEqual(psqlAs(ALICE, set("enc-1")), "t", "the owner sets it, and has_app_secret follows");
        assertThrows(() => psqlAs(ALICE, `update crm.${table} set has_app_secret = false where id = '${id}'`), "has_app_secret can't be written");
        assertEqual(psqlAs(CAROL, set("viewer")), "", "a viewer can't change it");
        assertEqual(psqlAs(BOB, set("bob")), "", "another business can't change it");
        assertEqual(psqlAs(BOB, `select count(*) from crm.${table} where id = '${id}'`), "0", "or see it");
        assertEqual(psql(`set local role service_role; select app_secret_encrypted from crm.${table} where id = '${id}';`), "enc-1", "the webhook reads it, unchanged");

        psql(`update core.licenses set status = 'expired' where business_id = '${alice}' and module_key = 'crm';`);
        assertEqual(psqlAs(ALICE, `select count(*) from crm.${table}`), "0", "unreadable once the licence expires");
        assertEqual(psql(`select app_secret_encrypted from crm.${table} where id = '${id}'`), "enc-1", "but kept (ADR-9)");
        psql(`update core.licenses set status = 'active' where business_id = '${alice}' and module_key = 'crm';`);
      }
      console.log("\nAll own-Meta-app checks passed.");
    },
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
