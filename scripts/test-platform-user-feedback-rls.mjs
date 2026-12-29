#!/usr/bin/env node
/**
 * RLS + behaviour test for PLATFORM-P1-19.1 (20261225190000_platform_user_feedback.sql):
 *   - a signed-in user sends feedback only as themselves and only for a business they belong to;
 *   - no user, superadmin included, reads or writes the messages directly;
 *   - only a superadmin turns feedback off, with a reason, audited; off refuses new messages
 *     and keeps the old ones;
 *   - ten an hour per person;
 *   - PLATFORM-P1-19.2 (20261229040000): a message is feedback or a complaint, under the same
 *     rules, and the older three-argument call still works, as feedback;
 *   - PLATFORM-P1-19.3 (20261229050000): only messages sent while tickets are switched on wait
 *     to be handed over, and deleting an account marks what was handed over to be forgotten.
 */
import { join } from "node:path";
import { withTestDatabase } from "./lib/rls-test-harness.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const ALICE = "99999999-9999-9999-9999-99999999fb01"; // a customer
const BOB = "99999999-9999-9999-9999-99999999fb02"; // another customer
const ZOE = "99999999-9999-9999-9999-99999999fb03"; // platform superadmin

const send = (message, page = "'/acme/crm'", business = "null", kind = "feedback") =>
  `select platform.submit_feedback('${message}', ${page}, ${business}, '${kind}')`;

async function main() {
  await withTestDatabase({
    dbNamePrefix: "platform_user_feedback_test",
    migrationsDir: join(ROOT, "supabase", "migrations"),
    stubFile: join(ROOT, "supabase", "tests", "local-stub.sql"),
    testFn: async ({ psql, psqlAs, assertEqual, assertThrows }) => {
      psql(`insert into auth.users (id, email) values ('${ALICE}', 'a-fb@example.com'), ('${BOB}', 'b-fb@example.com'), ('${ZOE}', 'z-fb@example.com')`);
      psql(`set local role service_role; insert into platform.admins (user_id) values ('${ZOE}');`);
      const businessOf = (user, name) =>
        psqlAs(user, `insert into core.businesses (account_id, name) select account_id, '${name}' from core.account_members where user_id = '${user}' returning id;`);
      const aliceBusiness = businessOf(ALICE, "Alice FB");
      const bobBusiness = businessOf(BOB, "Bob FB");

      console.log("Sending...");
      psqlAs(ALICE, send("  Love it  ", "'/acme/crm'", `'${aliceBusiness}'`, "complaint"));
      assertEqual(
        psql(`select user_id || '|' || business_id || '|' || message || '|' || page || '|' || kind from platform.user_feedback`),
        `${ALICE}|${aliceBusiness}|Love it|/acme/crm|complaint`,
        "stored as the sender, with their business, page and kind",
      );
      assertThrows(() => psqlAs(ALICE, send("x", "'/x'", `'${bobBusiness}'`)), "another customer's business is refused");
      assertThrows(() => psqlAs(ALICE, send("   ")), "a blank message is refused");
      assertThrows(() => psqlAs(ALICE, send("x".repeat(2001))), "an over-long message is refused");
      assertThrows(() => psqlAs(ALICE, send("x", "'/x?token=1'")), "a query string is refused");
      assertThrows(() => psqlAs(ALICE, send("x", "'/x'", "null", "praise")), "an unknown kind is refused");
      assertThrows(() => psql(`set local role anon; ${send("x")}`), "signed-out visitors can't send");
      const older = (business) => `select platform.submit_feedback('older app', '/x', ${business})`;
      assertThrows(() => psql(`set local role anon; ${older("null")}`), "nor through the older call");
      assertThrows(() => psqlAs(BOB, older(`'${aliceBusiness}'`)), "the older call keeps the same rules");
      psqlAs(BOB, older("null"));
      assertEqual(psql(`select user_id || '|' || kind from platform.user_feedback where message = 'older app'`), `${BOB}|feedback`, "the older call is saved as feedback");
      psql(`delete from platform.user_feedback where message = 'older app'`);

      console.log("Reading and writing directly...");
      for (const [who, user] of [["the sender", ALICE], ["a superadmin's own session", ZOE]]) {
        assertThrows(() => psqlAs(user, `select * from platform.user_feedback`), `${who} can't read messages directly`);
        assertThrows(() => psqlAs(user, `insert into platform.user_feedback (message) values ('x')`), `${who} can't insert directly`);
        assertThrows(() => psqlAs(user, `update platform.feedback_settings set enabled = false`), `${who} can't flip the switch directly`);
      }
      assertEqual(psqlAs(ALICE, `select enabled from platform.feedback_settings`), "t", "on by default, and any signed-in user can see that");

      console.log("The switch...");
      assertThrows(() => psqlAs(ALICE, `select platform.set_feedback_enabled(false, 'no')`), "a customer can't turn it off");
      assertThrows(() => psqlAs(ZOE, `select platform.set_feedback_enabled(false, ' ')`), "a reason is required");
      psqlAs(ZOE, `select platform.set_feedback_enabled(false, 'too much spam')`);
      assertThrows(() => psqlAs(ALICE, send("while off")), "sending is refused while it is off");
      assertEqual(psql(`select count(*) from platform.user_feedback`), "1", "what was sent before is kept");
      psqlAs(ZOE, `select platform.set_feedback_enabled(true, 'back')`);
      assertEqual(
        psql(`select string_agg(reason || ':' || (previous_value->>'enabled') || '->' || (new_value->>'enabled'), ',' order by performed_at) from platform.audit_log where resource_type = 'feedback_settings'`),
        "too much spam:true->false,back:false->true",
        "both changes are audited with before and after",
      );

      console.log("The hourly limit...");
      for (let i = 2; i <= 10; i++) psqlAs(ALICE, send(`number ${i}`));
      assertThrows(() => psqlAs(ALICE, send("number 11")), "an eleventh within the hour is refused");
      psqlAs(BOB, send("mine"));
      psql(`update platform.user_feedback set created_at = now() - interval '2 hours' where user_id = '${ALICE}'`);
      psqlAs(ALICE, send("an hour later"));

      console.log("Tickets...");
      const states = (user) => psql(`select string_agg(message || ':' || ticket_state, ',' order by message) from platform.user_feedback where user_id ${user}`);
      assertEqual(psql(`select count(*) from platform.user_feedback where ticket_state <> 'none'`), "0", "off by default, so nothing waits to be handed over");
      assertThrows(() => psqlAs(ZOE, `update platform.feedback_settings set tickets_enabled = true`), "a superadmin's own session can't switch it on");
      psql(`update platform.feedback_settings set tickets_enabled = true`);
      psqlAs(BOB, send("new"));
      psqlAs(BOB, send("handed over"));
      psql(`update platform.user_feedback set ticket_state = 'sent' where message = 'handed over'`);
      assertEqual(states(`= '${BOB}'`), "handed over:sent,mine:none,new:waiting", "only messages sent after it was switched on wait");
      psql(`update platform.user_feedback set business_id = null where user_id = '${BOB}'`);
      assertEqual(states(`= '${BOB}'`), "handed over:sent,mine:none,new:waiting", "nothing else marks a message to be forgotten");
      psql(`delete from core.accounts where id in (select account_id from core.account_members where user_id = '${BOB}'); delete from auth.users where id = '${BOB}'`);
      assertEqual(states("is null"), "handed over:forget,mine:none,new:forget", "deleting the account marks them to be forgotten");

      console.log("\nAll user feedback checks passed.");
    },
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
