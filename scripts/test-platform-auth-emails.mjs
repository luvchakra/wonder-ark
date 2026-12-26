#!/usr/bin/env node
/**
 * ARK-83: platform.queue_auth_email(), the function Supabase Auth's Send Email Hook calls.
 *
 * What this proves:
 *   - only Auth can call it, and nobody signed in can read or write the queue or its settings;
 *   - it notes the email without its address or link, and posts exactly the content it hashed;
 *   - a rolled-back sign-up posts nothing, and it refuses while the app's address isn't set;
 *   - old rows are cleared.
 */
import { join } from "node:path";
import { withTestDatabase } from "./lib/rls-test-harness.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const ALICE = "88888888-8888-8888-8888-888888888831";
const ZOE = "88888888-8888-8888-8888-888888888832"; // platform superadmin
const EVENT = JSON.stringify({ user: { email: "zoë@example.com" }, email_data: { token_hash: "secret-link", email_action_type: "signup" } });
const asAuth = (sql) => `set local role supabase_auth_admin; ${sql}`;
const queue = asAuth(`select platform.queue_auth_email('${EVENT}'::jsonb)`);

async function main() {
  await withTestDatabase({
    dbNamePrefix: "platform_auth_emails_test",
    migrationsDir: join(ROOT, "supabase", "migrations"),
    stubFile: join(ROOT, "supabase", "tests", "local-stub.sql"),
    testFn: async ({ psql, psqlAs, assertEqual, assertThrows }) => {
      psql(`
        insert into auth.users (id, email) values ('${ALICE}', 'alice@example.com'), ('${ZOE}', 'zoe@example.com');
        insert into platform.admins (user_id) values ('${ZOE}');
      `);

      assertThrows(() => psql(queue), "refused while the app's address isn't set");
      assertThrows(() => psql(`insert into platform.auth_email_settings (app_url) values ('https://ark.example.com/path')`), "the address is a site, not a page");
      psql(`insert into platform.auth_email_settings (app_url) values ('https://ark.example.com')`);

      psql(`insert into platform.auth_emails (kind, body_sha256, created_at) values ('old', 'x', now() - interval '31 days')`);
      assertEqual(psql(queue), "{}", "Auth gets the empty answer it expects");
      assertEqual(psql(`select string_agg(kind || ':' || status, ',') from platform.auth_emails`), "signup:queued", "one waiting email; the old one is gone");
      assertEqual(psql(`select count(*) from platform.auth_emails e where e::text ~ 'example.com|secret-link'`), "0", "no address or link is kept");
      assertEqual(
        psql(`select q.url || ' ' || (encode(sha256(q.body), 'hex') = e.body_sha256) from net.http_request_queue q join platform.auth_emails e on e.id::text = q.headers ->> 'x-auth-email-id'`),
        "https://ark.example.com/api/webhooks/auth-email true",
        "the app is sent the row's id and exactly the content that was hashed",
      );

      psql(`begin; ${queue}; rollback;`);
      assertEqual(psql(`select count(*) from net.http_request_queue`), "1", "a rolled-back sign-up posts nothing");

      for (const user of [ALICE, ZOE]) {
        assertThrows(() => psqlAs(user, `select platform.queue_auth_email('${EVENT}'::jsonb)`), "a signed-in user can't queue an email");
        for (const table of ["auth_emails", "auth_email_settings"]) {
          assertThrows(() => psqlAs(user, `select * from platform.${table}`), `a signed-in user can't read ${table}`);
        }
        assertThrows(() => psqlAs(user, `update platform.auth_email_settings set app_url = 'https://evil.example'`), "or point the emails elsewhere");
      }
      assertThrows(() => psql(`set local role anon; select platform.queue_auth_email('${EVENT}'::jsonb)`), "a visitor can't either");
      assertThrows(() => psql(asAuth(`select * from platform.auth_emails`)), "Auth itself can only call the function");
    },
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
