#!/usr/bin/env node
/**
 * ARK-58, ARK-59, ARK-60, ARK-62: dates on the business's own calendar, a job releasing only the
 * stock it reserved, and a Service invoice issued once with one number.
 */
import { join } from "node:path";
import { withTestDatabase } from "./lib/rls-test-harness.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const ALICE = "11111111-1111-1111-1111-111111111111";
const BOB = "22222222-2222-2222-2222-222222222222";

async function main() {
  await withTestDatabase({
    dbNamePrefix: "business_dates_test",
    migrationsDir: join(ROOT, "supabase", "migrations"),
    stubFile: join(ROOT, "supabase", "tests", "local-stub.sql"),
    testFn: async ({ psql, psqlAs, psqlAsAsync, assertEqual, assertThrows }) => {
      const alice = (sql) => psqlAs(ALICE, sql);
      psql(`
        insert into auth.users (id, email) values ('${ALICE}', 'alice@example.com'), ('${BOB}', 'bob@example.com');
        grant usage on schema core, fsm, inventory to authenticated;
        grant select, insert, update, delete on all tables in schema core, fsm, inventory to authenticated;
      `);
      const businessOf = (user, name) => {
        const id = psql(`insert into core.businesses (account_id, name)
          select account_id, '${name}' from core.account_members where user_id = '${user}' returning id;`);
        psql(`insert into core.business_members (business_id, user_id, role) values ('${id}', '${user}', 'owner') on conflict do nothing;
          insert into core.licenses (account_id, business_id, module_key, status)
          select account_id, '${id}', m, 'active' from core.businesses, unnest(array['fsm','inventory','gst']) m where id = '${id}' on conflict do nothing;`);
        return id;
      };
      const business = businessOf(ALICE, "e2e-qa Alice");
      const party = alice(`insert into core.parties (business_id, name) values ('${business}', 'e2e-qa customer') returning id`);
      const setZone = (zone) =>
        psql(`insert into core.business_settings (business_id, timezone) values ('${business}', ${zone === null ? "default" : `'${zone}'`})
              on conflict (business_id) do update set timezone = excluded.timezone`);

      console.log("Dates follow the business's own time zone (ARK-58)...");
      // Kiritimati (UTC+14) and Pago Pago (UTC-11) are never on the same date, so one of them
      // always differs from the server's.
      for (const zone of ["Pacific/Kiritimati", "Pacific/Pago_Pago", "Asia/Kolkata"]) {
        setZone(zone);
        const today = psql(`select (now() at time zone '${zone}')::date`);
        assertEqual(alice(`select core.business_today('${business}')`), today, `today in ${zone}`);
        assertEqual(
          alice(`insert into core.documents (business_id, doc_type, source_module, party_id) values ('${business}', 'invoice', 'fsm', '${party}') returning doc_date`),
          today, `a document with no date is dated today in ${zone}`);
        assertEqual(
          alice(`insert into core.payments (business_id, party_id, method, amount) values ('${business}', '${party}', 'cash', 1) returning payment_date`),
          today, `a payment with no date is dated today in ${zone}`);
      }
      const job = alice(`insert into fsm.jobs (business_id, party_id) values ('${business}', '${party}') returning id`);
      setZone("Pacific/Kiritimati");
      assertEqual(
        alice(`insert into fsm.expenses (business_id, job_id, description, amount) values ('${business}', '${job}', 'e2e-qa', 1) returning incurred_on = core.business_today('${business}')`),
        "t", "an expense with no date is dated today on the business's calendar");
      assertEqual(
        alice(`insert into core.documents (business_id, doc_type, source_module, party_id, doc_date) values ('${business}', 'invoice', 'fsm', '${party}', '2020-02-03') returning doc_date`),
        "2020-02-03", "a date that was given is kept");
      const orderDate = alice(`insert into inventory.sales_orders (org_id, customer_id) values ('${business}', '${party}') returning id`);
      assertEqual(alice(`select doc_date = core.business_today('${business}') from core.documents where id = '${orderDate}'`), "t", "a sales order too");
      setZone("Not/AZone");
      assertEqual(alice(`select core.business_today('${business}') = (now() at time zone 'Asia/Kolkata')::date`), "t", "a zone that doesn't exist falls back to India");
      setZone("Asia/Kolkata");

      console.log("A job releases only what it reserved (ARK-59) and uses it first (ARK-60)...");
      const item = alice(`insert into core.items (business_id, name, sku) values ('${business}', 'e2e-qa part', 'E2E-P') returning id`);
      const wh = alice(`insert into inventory.warehouses (business_id, name, code) values ('${business}', 'e2e-qa', 'E2E') returning id`);
      alice(`insert into inventory.stock_movements (business_id, item_id, warehouse_id, type, quantity) values ('${business}', '${item}', '${wh}', 'inbound', 10)`);
      const adjust = (type, qty, ref) => alice(`select inventory.adjust_stock_for_contract('${business}', '${item}', '${wh}', '${type}', ${qty}, '${ref}')`);
      const held = (ref) => alice(`select coalesce(sum(quantity), 0)::int from inventory.reserved_for_reference('${business}', '${ref}')`);
      const level = () => alice(`select quantity::int || '/' || reserved::int from inventory.stock_levels where item_id = '${item}'`);
      adjust("reserve", 6, "fsm.jobs:one");
      assertThrows(() => adjust("reserve", 6, "fsm.jobs:two"), "a second job can't reserve what isn't there");
      assertThrows(() => adjust("unreserve", 6, "fsm.jobs:two"), "nor release the first job's reservation");
      assertThrows(() => adjust("outbound", 6, "fsm.jobs:two"), "nor use it");
      assertEqual(level(), "10/6", "the first job's reservation is untouched");
      adjust("outbound", 4, "fsm.jobs:one");
      assertEqual(level(), "6/2", "using 4 of 6 reserved takes them out of both stock and reservation");
      assertEqual(held("fsm.jobs:one"), "2", "and leaves 2 held");
      alice(`insert into inventory.stock_movements (business_id, item_id, warehouse_id, type, quantity, reference) values ('${business}', '${item}', '${wh}', 'unreserve', 1, 'fsm.jobs:one:consumption')`);
      assertEqual(held("fsm.jobs:one"), "1", "a return recorded the older way still counts against the job");
      adjust("outbound", 6, "fsm.jobs:one");
      assertEqual(level(), "0/0", "using more than is reserved takes the rest from free stock");
      assertThrows(() => psqlAs(BOB, `select inventory.adjust_stock_for_contract('${business}', '${item}', '${wh}', 'reserve', 1, 'x')`), "another customer can't");

      console.log("An invoice is issued once, with one number (ARK-62)...");
      const draft = () => alice(`insert into core.documents (business_id, doc_type, source_module, party_id, source_ref) values ('${business}', 'invoice', 'fsm', '${party}', '{"job_id":"j"}') returning id`);
      const first = draft();
      const results = await Promise.all(Array.from({ length: 6 }, () => psqlAsAsync(ALICE, `select coalesce(fsm.issue_invoice('${business}', '${first}', 12.5), 'none')`)));
      const numbers = results.map((r) => r.trim().split("\n").pop()).filter((r) => r !== "none");
      assertEqual(String(numbers.length), "1", "of six clicks at once, one issues it");
      assertEqual(alice(`select status || ' ' || number || ' ' || (source_ref->>'cost_of_goods') || ' ' || (source_ref->>'job_id') from core.documents where id = '${first}'`),
        `issued ${numbers[0]} 12.5 j`, "with that number, its cost and its job");
      const next = alice(`select fsm.issue_invoice('${business}', '${draft()}')`);
      assertEqual(String(Number(next.slice(-4)) - Number(numbers[0].slice(-4))), "1", "no number was skipped");
      assertThrows(() => psqlAs(BOB, `select fsm.issue_invoice('${business}', '${draft()}')`), "another customer can't issue it");
      console.log("All business date and Service write checks passed.");
    },
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
