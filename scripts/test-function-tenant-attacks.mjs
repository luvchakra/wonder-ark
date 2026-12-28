#!/usr/bin/env node
/**
 * Every database function a signed-in user can call refuses another customer's data
 * (SEC-2, closing coverage gap G-15).
 *
 * The list comes from the database itself, so a new function is attacked without anyone
 * adding it here. Two customers get the same full set of records. Alice, who owns business
 * A, then calls each function with Bob's ids:
 *   - "theirs": every id is Bob's;
 *   - "mixed":  Alice's own business id with Bob's record ids.
 * A call leaks if it writes any row, returns any value, or mentions any of Bob's records.
 *
 * A refusal only counts when it is about access. A call that merely failed on bad arguments
 * would look the same, so unless the function answered "not allowed", Bob makes the same
 * call with his own ids and has to get a different outcome (for `platform` functions, the
 * platform operator does).
 *
 * When this fails for a new function:
 *   - "leaks": it must check membership (core.user_business_ids()) or be service_role only;
 *   - "no value for parameter": add one of Bob's records to seedTenant() under that name;
 *   - "not proven": give it arguments that work for Bob, in ARGS.
 */
import { createHash } from "node:crypto";
import { join } from "node:path";
import { withTestDatabase } from "./lib/rls-test-harness.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const SCHEMAS = ["core", "discovery", "inventory", "gst", "fsm", "crm", "platform"];
const ALICE = "11111111-1111-1111-1111-111111111111";
const BOB = "22222222-2222-2222-2222-222222222222";
const OPERATOR = "55555555-5555-5555-5555-555555555555"; // runs the platform
const STAFF = { [ALICE]: "33333333-3333-3333-3333-333333333333", [BOB]: "44444444-4444-4444-4444-444444444444" };

const BUSINESS_PARAMS = new Set(["p_business_id", "p_business", "_business_id", "_business", "_org_id"]);

/** Functions whose answer is not a customer's data. They still may not write or name one of
 * Bob's records; only "returned something" and the proof are waived. */
const NOT_CUSTOMER_DATA = {
  "core.audit_log_row_hash": "hashes the row the caller passes in",
  "core.business_slug_available": "public web addresses are unique across customers, so taken/free is the point",
  "core.business_slug_problem": "checks the text passed in",
  "core.business_today": "today's date; another customer's time zone stays hidden, so it is the default zone's date",
  "core.called_from_inventory": "reads the caller's own call stack",
  "core.document_edit_permissions": "maps the text passed in",
  "core.email_hash": "hashes the text passed in",
  "core.get_invitation": "needs the secret link; the wrong person sees only the address it was sent to",
  "core.has_module": "yes/no on whether a business has a module; row policies call it after the membership check",
  "core.has_module_write": "as has_module",
  "core.is_read_only_permission": "checks the text passed in",
  "core.is_voiding_payment": "reads a flag of the caller's own transaction",
  "core.module_switched_on": "whether a module is on for the whole platform, which every customer may see",
  "core.module_view_permission": "maps the text passed in",
  "core.role_is_owner": "yes only for the built-in owner role, which every business shares",
  "core.whatsapp_contact_hash": "hashes the text passed in",
  "platform.accept_legal_document_versions": "records the caller's own acceptance",
  "platform.billing_provider_snapshot": "formats the row the caller passes in",
  "platform.environment_label": "maps the text passed in",
  "platform.feature_rollout_bucket": "a hash of the two values passed in",
  "platform.is_pilot": "yes/no on whether the caller came in on a pilot invite",
  "platform.is_superadmin": "yes/no on whether a user runs the platform",
  "platform.my_legal_status": "published legal documents and the caller's own acceptance",
};

/** Mixed calls that rightly succeed. */
const MIXED_ALLOWED = {
  "core.write_audit_log": "an entry in the caller's own log; the actor is forced to the caller (asserted below)",
};

/** SQL values by parameter: "schema.function:param", then "schema.param", then "param".
 * Ids come from seedTenant() the same way. */
const ARGS = {
  "core.has_business_permission:p_key": "'business.view'",
  "core.has_permission:p_key": "'business.view'",
  "core.licensed_business_ids:p_key": "'gst'",
  "core.write_licensed_business_ids:p_key": "'gst'",
  "core.create_business_with_address:p_environment": "'production'",
  "core.create_business_with_address:p_slug": "'e2e-qa-attack'",
  "core.record_domain_event_attempt:p_outcome": "'processed'",
  "core.set_member_status:p_status": "'suspended'",
  "core.handoff_business_ids:p_permission": "'discovery.manage'",
  "discovery.handoff_workspace_ids:p_permission": "'discovery.manage'",
  "discovery.move_investor_stage:p_from": "'identified'",
  "discovery.move_investor_stage:p_to": "'researched'",
  "inventory._movement_type": "'reserve'",
  "inventory._reference": "'e2e-qa-reserved'",
  "inventory._is_full": "false",
  "gst.p_from": "'2000-01-01'",
  "gst.p_to": "'2100-01-01'",
  p_dimension: "'party'",
  p_email: "'suppressed@example.com'",
  p_feature_key: "'e2e_qa_flag'",
  p_key: "'gst'",
  p_keys: "array['business.view']",
  p_module: "'discovery'",
  p_period: "'2026-12'",
  p_permission_keys: "array['business.view']",
  p_reason: "'e2e-qa reason'",
  p_resource_key: "'ai_runs'",
  p_stage: "'identified'",
  p_template_key: "null",
};

const TYPE_DEFAULTS = {
  text: "'e2e-qa'",
  boolean: "true",
  integer: "1",
  numeric: "1",
  date: "current_date",
  "timestamp with time zone": "(now() + interval '1 day')",
  jsonb: "'{}'",
  "text[]": "'{}'",
  "uuid[]": "'{}'",
};

function valueFor(fn, param, tenant) {
  const keys = [`${fn.name}:${param.name}`, `${fn.schema}.${param.name}`, param.name];
  for (const key of keys) {
    if (key in tenant.ids) return `'${tenant.ids[key]}'::${param.type}`;
    if (key in ARGS) return `${ARGS[key]}::${param.type}`;
  }
  if (param.type in TYPE_DEFAULTS) return `${TYPE_DEFAULTS[param.type]}::${param.type}`;
  if (param.composite) return `null::${param.type}`;
  throw new Error(`no value for parameter ${param.name} (${param.type})`);
}

function callSql(fn, tenant, businessTenant = tenant) {
  const args = fn.params.map((p) => valueFor(fn, p, BUSINESS_PARAMS.has(p.name) ? businessTenant : tenant));
  return `select * from ${fn.name}(${args.join(", ")})`;
}

const isEmpty = (value) => value === null || value === false || value === 0 || value === "" || (Array.isArray(value) && value.length === 0);
const returnsNothing = (outcome) => outcome.rows.every((row) => Object.values(row).every(isEmpty));

/** Why this outcome of a call Alice made is a leak, or null. */
function leakIn(fn, outcome, bob) {
  if (outcome.error) return null;
  if (outcome.writes > 0) return `wrote ${outcome.writes} row(s)`;
  const text = JSON.stringify(outcome.rows);
  const named = bob.markers.find((marker) => text.includes(marker));
  if (named) return `returned Bob's ${named}`;
  if (!returnsNothing(outcome) && !(fn.name in NOT_CUSTOMER_DATA) && fn.params.length > 0 && fn.hasId) {
    return `returned ${text.slice(0, 160)}`;
  }
  return null;
}

const deniesAccess = (o) => o.error && (o.state === "42501" || /^forbidden|not a member/i.test(o.error));
const differs = (alice, bob) =>
  !bob.error && (Boolean(alice.error) || bob.writes > 0 || JSON.stringify(alice.rows) !== JSON.stringify(bob.rows));

/** Attacks every listed function and returns the problems found. */
function attack(functions, { alice, bob, run }) {
  const problems = [];
  const calls = [];
  for (const fn of functions) {
    try {
      const theirs = callSql(fn, bob);
      calls.push({ fn, variant: "theirs", user: ALICE, sql: theirs }, { fn, variant: "control", user: fn.schema === "platform" ? OPERATOR : BOB, sql: theirs });
      const mixable = fn.params.some((p) => BUSINESS_PARAMS.has(p.name)) && fn.params.some((p) => p.type === "uuid" && !BUSINESS_PARAMS.has(p.name));
      if (mixable && !(fn.name in MIXED_ALLOWED)) calls.push({ fn, variant: "mixed", user: ALICE, sql: callSql(fn, bob, alice) });
    } catch (error) {
      problems.push(`${fn.signature}: ${error.message}`);
    }
  }
  const outcomes = run(calls);
  const byFunction = new Map();
  calls.forEach((call, i) => {
    const entry = byFunction.get(call.fn) ?? {};
    entry[call.variant] = outcomes[i];
    byFunction.set(call.fn, entry);
  });
  for (const [fn, { control, ...attacks }] of byFunction) {
    let proven = fn.name in NOT_CUSTOMER_DATA;
    for (const [variant, outcome] of Object.entries(attacks)) {
      const leak = leakIn(fn, outcome, bob);
      if (leak) problems.push(`${fn.signature} leaks (${variant}): ${leak}`);
      if (deniesAccess(outcome) || differs(outcome, control)) proven = true;
    }
    if (!proven) problems.push(`${fn.signature}: not proven; Alice got ${JSON.stringify(attacks)}, the rightful caller got ${JSON.stringify(control)}`);
  }
  return problems;
}

/** One customer with a record of every kind some function takes the id of. `user` owns it. */
function seedTenant(psql, user, name) {
  const as = (sql) => psql(`set local request.jwt.claim.sub = '${user}'; ${sql}`);
  const add = (table, values) =>
    as(`insert into ${table} (${Object.keys(values).join(", ")}) values (${Object.values(values).join(", ")}) returning id;`);
  const q = (value) => `'${value}'`;
  const slug = name.toLowerCase().replace(/\W+/g, "-");

  const account = psql(`select account_id from core.account_members where user_id = '${user}'`);
  const business = add("core.businesses", { account_id: q(account), name: q(name) });
  const unclaimed = add("core.businesses", { account_id: q(account), name: q(`${name} unclaimed`) });
  psql(`delete from core.business_members where business_id = '${unclaimed}'`);
  psql(`
    insert into core.business_members (business_id, user_id, role) values
      ('${business}', '${user}', 'owner'), ('${business}', '${STAFF[user]}', 'viewer') on conflict do nothing;
    insert into core.licenses (account_id, business_id, module_key, status)
      select '${account}', '${business}', key, 'active' from core.modules on conflict do nothing;
    insert into core.ai_credit_balances (account_id, remaining_runs) values ('${account}', 5);
    insert into core.communication_suppressions (business_id, email_hash, reason)
      values ('${business}', core.email_hash('suppressed@example.com'), 'unsubscribe');
  `);
  const b = { business_id: q(business) };
  const member = psql(`select id from core.business_members where business_id = '${business}' and user_id = '${STAFF[user]}'`);
  const role = add("core.roles", { ...b, key: "'e2e_qa'", name: "'e2e-qa role'", role_type: "'custom'" });
  psql(`insert into core.role_permission_grants (role_id, permission_key) values ('${role}', 'business.view')`);
  const token = createHash("sha256").update(`e2e-qa-token-${slug}`).digest("hex");
  const invitation = add("core.business_invitations", {
    ...b, email: q(`invitee@${slug}.example`), role_id: q(role), invited_by: q(user), token_hash: q(token), expires_at: "now() + interval '1 day'",
  });

  const party = add("core.parties", { ...b, name: q(`${name} customer`) });
  const contact = add("core.party_contacts", { ...b, party_id: q(party) });
  const address = add("core.addresses", { ...b, party_id: q(party), kind: "'service'" });
  const item = add("core.items", { ...b, name: q(`${name} item`), sku: "'E2E-1'" });
  const employee = add("core.employees", b);
  const attachment = add("core.attachments", { ...b, entity_type: "'party'", entity_id: q(party), storage_path: q(`${business}/x`), file_name: "'x'" });
  const payment = add("core.payments", { ...b, party_id: q(party), method: "'cash'", amount: "10" });
  const domainEvent = add("core.domain_events", { ...b, type: "'e2e-qa'", required_module: "'discovery'", status: "'parked'" });

  // Stock, and each document in the state its function needs.
  const warehouse = add("inventory.warehouses", { ...b, name: "'Main'", code: "'MN'" });
  const secondWarehouse = add("inventory.warehouses", { ...b, name: "'Second'", code: "'SC'" });
  add("inventory.stock_movements", { ...b, item_id: q(item), warehouse_id: q(warehouse), type: "'inbound'", quantity: "1000" });
  add("inventory.stock_movements", { ...b, item_id: q(item), warehouse_id: q(warehouse), type: "'reserve'", quantity: "1", reference: "'e2e-qa-reserved'" });
  const document = (type, status = "draft", module = "inventory") => {
    const id = add("core.documents", {
      ...b, doc_type: q(type), source_module: q(module), party_id: q(party), source_ref: `jsonb_build_object('warehouse_id', '${warehouse}')`,
    });
    const line = add("core.document_lines", { ...b, document_id: q(id), item_id: q(item), quantity: "5", unit_price: "20" });
    if (status !== "draft") as(`update core.documents set status = '${status}' where id = '${id}'`);
    return { id, line };
  };
  const draftOrder = document("sales_order").id;
  const confirmedOrder = document("sales_order").id;
  as(`select inventory.confirm_sales_order('${confirmedOrder}')`);
  const shippedOrder = document("sales_order").id;
  as(`select inventory.confirm_sales_order('${shippedOrder}')`);
  as(`select inventory.ship_sales_order('${shippedOrder}')`);
  const invoice = as(`select inventory.generate_sales_invoice('${shippedOrder}')`);
  as(`update core.documents set status = 'sent' where id = '${invoice}'`);
  const salesReturn = as(`insert into inventory.sales_returns (org_id, sales_order_id) values ('${business}', '${shippedOrder}') returning id`);
  as(`insert into inventory.sales_return_items (org_id, sales_return_id, product_id, quantity, unit_price)
      values ('${business}', '${salesReturn}', '${item}', 1, 20)`);
  const serviceInvoice = document("invoice", "draft", "fsm").id;
  const purchaseOrder = document("purchase_order", "sent");
  document("supplier_bill", "approved", "gst");
  let transfers = 0;
  const transfer = (...statuses) => {
    const id = add("inventory.stock_transfers", {
      ...b, transfer_number: q(`XFER-${++transfers}`), source_warehouse_id: q(warehouse), destination_warehouse_id: q(secondWarehouse),
    });
    const line = add("inventory.stock_transfer_items", { ...b, stock_transfer_id: q(id), item_id: q(item), quantity: "5" });
    for (const status of statuses) as(`update inventory.stock_transfers set status = '${status}' where id = '${id}'`);
    return { id, line };
  };
  const draftTransfer = transfer();
  const approvedTransfer = transfer("requested", "approved");
  const movingTransfer = transfer("requested", "approved");
  as(`select inventory.ship_stock_transfer('${movingTransfer.id}')`);

  const lead = add("crm.lead", { ...b, party_id: q(party) });
  const conversation = add("crm.conversation", { ...b, primary_channel: "'email'" });
  const crm = {
    p_activity_id: add("crm.activity", { ...b, type: "'note'", party_id: q(party) }),
    p_channel_id: add("crm.channels", { ...b, kind: "'email'", name: "'e2e-qa'" }),
    p_channel_connection_id: add("crm.channel_connection", { ...b, channel: "'email'", provider: "'e2e-qa'", external_account_id: q(slug) }),
    p_conversation_id: conversation,
    p_interaction_id: add("crm.interaction", { ...b, conversation_id: q(conversation), channel: "'email'", direction: "'inbound'" }),
    p_lead_id: lead,
    p_stage_id: add("crm.opportunity_stage", { ...b, key: "'e2e_qa'", name: "'e2e-qa'" }),
    p_product_interest_id: add("crm.product_interest", { ...b, item_id: q(item), lead_id: q(lead) }),
    p_review_item_id: add("crm.review_item", { ...b, provider: "'google'", external_review_id: q(slug), occurred_at: "now()" }),
  };
  const crmOpportunity = add("crm.opportunity", { ...b, party_id: q(party) });
  const fsm = {
    p_job_id: add("fsm.jobs", { ...b, party_id: q(party) }),
    p_template_id: add("fsm.recurring_templates", { ...b, party_id: q(party), rrule: "'FREQ=WEEKLY'" }),
    p_service_type_id: add("fsm.service_types", { ...b, name: "'e2e-qa'" }),
  };

  const statement = add("gst.gstr2b_statements", { ...b, return_period: "'2026-12'", source: "'manual_upload'", raw: "'{}'" });
  const gstr2b = add("gst.gstr2b_documents", {
    ...b, statement_id: q(statement), section: "'b2b'", document_type: "'invoice'", supplier_gstin: "'27AAAAA0000A1Z5'", document_number: "'1'",
  });
  for (const [table, extra] of [["einvoice", ["auth_url", "generate_url", "cancel_url"]], ["eway_bill", ["auth_url", "generate_url", "cancel_url"]], ["gstr2b", ["fetch_url"]]]) {
    as(`insert into gst.${table}_credentials (business_id, gsp_provider, ${extra.join(", ")})
          values ('${business}', 'e2e-qa', ${extra.map(() => "'https://gsp.example'").join(", ")})`);
  }
  const cash = add("gst.accounts", { ...b, account_number: "'E2E1'", name: "'e2e-qa cash'", type: "'asset'" });
  const sales = add("gst.accounts", { ...b, account_number: "'E2E2'", name: "'e2e-qa sales'", type: "'income'" });
  psql(`insert into gst.account_mappings (business_id, role_key, account_id) values ('${business}', 'cash', '${cash}')
        on conflict (business_id, role_key) do update set account_id = excluded.account_id`);
  const entry = add("gst.journal_entries", { ...b, posting_date: "current_date" });
  psql(`insert into gst.journal_lines (business_id, entry_id, line_number, account_id, debit, credit, party_id)
        values ('${business}', '${entry}', 1, '${cash}', 10, 0, '${party}'), ('${business}', '${entry}', 2, '${sales}', 0, 10, '${party}')`);
  as(`update gst.journal_entries set status = 'posted' where id = '${entry}'`);

  const product = add("discovery.products", { ...b, name: q(`${name} product`) });
  const workspace = psql(`select id from discovery.workspaces where product_id = '${product}'`);
  const investor = () =>
    add("discovery.investors", { ...b, party_id: q(add("core.parties", { ...b, name: q(`${name} investor`) })), investor_type: "'angel'" });
  const round = add("discovery.funding_rounds", { ...b, name: "'Seed'", round_type: "'seed'" });
  const pipeline = add("discovery.investor_pipeline", { ...b, investor_id: q(investor()), round_id: q(round), stage: "'identified'" });
  const override = add("platform.business_limit_overrides", {
    ...b, resource_key: "'ai_runs'", state: "'limited'", limit_value: "50", reason: "'e2e-qa'", starts_at: "now()", expires_at: "now() + interval '1 day'",
  });

  const ids = {
    ...Object.fromEntries([...BUSINESS_PARAMS].map((param) => [param, business])),
    "core.is_unclaimed_account_business:p_business_id": unclaimed,
    p_account: account,
    p_account_id: account,
    p_actor_id: user,
    p_user_id: user,
    p_entity_id: business,
    p_member_id: member,
    p_role_id: role,
    p_invitation_id: invitation,
    p_token_hash: token,
    p_party_id: party,
    p_contact_id: contact,
    p_party_contact_id: contact,
    p_address_id: address,
    p_item_id: item,
    p_employee_id: employee,
    p_attachment_id: attachment,
    p_payment_id: payment,
    p_document_id: invoice,
    "fsm.issue_invoice:p_invoice_id": serviceInvoice,
    "core.p_event_id": domainEvent,
    "fsm.p_event_id": add("fsm.events", { ...b, kind: "'work'", job_id: q(fsm.p_job_id), starts_at: "now()" }),
    "crm.p_opportunity_id": crmOpportunity,
    "fsm.p_opportunity_id": add("fsm.opportunities", { ...b, party_id: q(party) }),
    ...crm,
    ...fsm,
    p_gstr2b_document_id: gstr2b,
    p_warehouse_id: warehouse,
    _warehouse_id: warehouse,
    _item_id: item,
    _invoice_id: invoice,
    _sales_return_id: salesReturn,
    _document_line_id: purchaseOrder.line,
    "inventory.approve_sales_return:_document_id": salesReturn,
    "inventory.cancel_sales_order:_document_id": draftOrder,
    "inventory.confirm_sales_order:_document_id": draftOrder,
    "inventory.generate_sales_invoice:_document_id": confirmedOrder,
    "inventory.ship_sales_order:_document_id": confirmedOrder,
    "inventory.cancel_stock_transfer:_transfer_id": draftTransfer.id,
    "inventory.ship_stock_transfer:_transfer_id": approvedTransfer.id,
    "inventory.receive_stock_transfer_item:_item_id": movingTransfer.line,
    p_investor_id: investor(),
    p_round_id: round,
    p_pipeline_id: pipeline,
    // Platform-operator functions: refused before the id is looked at.
    "platform.p_id": override,
    p_audience_plan_id: override,
    p_scope_plan_id: override,
  };
  return { ids, business, account, item, role, markers: [...new Set([...Object.values(ids), product, workspace, cash, sales, name])] };
}

/** Every non-trigger function in our schemas a signed-in user may execute. Trigger functions
 * can't be called directly, and extension functions aren't ours. */
function callableFunctions(psql) {
  const rows = psql(`
    select coalesce(json_agg(json_build_object(
      'schema', n.nspname, 'name', n.nspname || '.' || p.proname, 'signature', p.oid::regprocedure::text, 'definer', p.prosecdef,
      'params', (select coalesce(json_agg(json_build_object('name', p.proargnames[a.i], 'type', format_type(a.t, null), 'composite', t.typtype = 'c') order by a.i), '[]')
                 from unnest(p.proargtypes::oid[]) with ordinality a(t, i) join pg_type t on t.oid = a.t)
    ) order by n.nspname, p.proname), '[]')
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = any (array[${SCHEMAS.map((s) => `'${s}'`).join(", ")}])
      and p.prokind in ('f', 'p') and p.prorettype not in ('trigger'::regtype, 'event_trigger'::regtype)
      and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e');
  `);
  return JSON.parse(rows).map((fn) => ({ ...fn, hasId: fn.params.some((p) => p.type === "uuid") }));
}

async function main() {
  await withTestDatabase({
    dbNamePrefix: "function_tenant_attacks_test",
    migrationsDir: join(ROOT, "supabase", "migrations"),
    stubFile: join(ROOT, "supabase", "tests", "local-stub.sql"),
    testFn: async ({ psql, psqlAs, assertEqual, assertThrows }) => {
      psql(`
        insert into auth.users (id, email) values ('${ALICE}', 'alice@example.com'), ('${BOB}', 'bob@example.com'),
          ('${OPERATOR}', 'operator@example.com'),
          ('${STAFF[ALICE]}', 'alice-staff@example.com'), ('${STAFF[BOB]}', 'bob-staff@example.com');
        insert into platform.feature_flags (feature_key, enabled, rollout_stage) values ('e2e_qa_flag', true, 'all');
        insert into platform.admins (user_id) values ('${OPERATOR}');
        insert into platform.platform_keys (name, encrypted_value, value_hint, value_fingerprint) values ('E2E_QA_KEY', 'x', 'x', 'x');
        create schema attack;
        -- Makes one call as a signed-in user, reports what came of it, and undoes it.
        create function attack.run(p_user uuid, p_sql text) returns jsonb language plpgsql as $$
        declare
          v_rows jsonb; v_before bigint; v_after bigint; v_state text; v_error text; v_detail text;
        begin
          begin
            select coalesce(sum(n_tup_ins + n_tup_upd + n_tup_del), 0) into v_before from pg_stat_xact_user_tables;
            perform set_config('request.jwt.claim.sub', p_user::text, true);
            set local role authenticated;
            execute format('select coalesce(jsonb_agg(to_jsonb(r)), ''[]'') from (%s) r', p_sql) into v_rows;
            reset role;
            select coalesce(sum(n_tup_ins + n_tup_upd + n_tup_del), 0) into v_after from pg_stat_xact_user_tables;
            raise exception 'undo' using errcode = 'ZZ999', detail = jsonb_build_object('rows', v_rows, 'writes', v_after - v_before)::text;
          exception when others then
            get stacked diagnostics v_state = returned_sqlstate, v_error = message_text, v_detail = pg_exception_detail;
            if v_state = 'ZZ999' then return v_detail::jsonb; end if;
            return jsonb_build_object('error', v_error, 'state', v_state);
          end;
        end $$;
      `);
      const alice = seedTenant(psql, ALICE, "Alice Co");
      const bob = seedTenant(psql, BOB, "Bob Co");
      const run = (calls) =>
        JSON.parse(
          psql(`select jsonb_agg(attack.run((c ->> 'user')::uuid, c ->> 'sql') order by i)
                from jsonb_array_elements($calls$${JSON.stringify(calls.map(({ user, sql }) => ({ user, sql })))}$calls$::jsonb) with ordinality t(c, i)`),
        );
      const context = { alice, bob, run };

      const functions = callableFunctions(psql);
      const problems = attack(functions, context);
      for (const problem of problems) console.log(`  PROBLEM ${problem}`);
      assertEqual(problems.length, 0, `none of the ${functions.length} callable functions (${functions.filter((f) => f.definer).length} bypass row security) gives Alice anything of Bob's`);

      // A function granted to PUBLIC can be run by every login of the database.
      assertEqual(
        psql(`
          select coalesce(string_agg(p.oid::regprocedure::text, ', ' order by 1), 'none')
          from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
          where p.pronamespace::regnamespace::text = any (array[${SCHEMAS.map((s) => `'${s}'`).join(", ")}])
            and p.prosecdef and a.grantee = 0`),
        "none",
        "no function that runs with the owner's rights is open to every login (revoke it from public)",
      );

      psql(SCHEMAS.map((s) => `create function ${s}.qa_new() returns int language sql as 'select 1'`).join(";"));
      const canRun = (role) => psql(`select coalesce(string_agg(n.nspname, ',' order by n.nspname), 'none') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where p.proname = 'qa_new' and has_function_privilege('${role}', p.oid, 'execute')`);
      assertEqual(canRun("anon"), "none", "a new function is closed to visitors");
      assertEqual(canRun("authenticated"), "none", "and to signed-in users, until a migration opens it");
      assertEqual(canRun("service_role"), "core,crm,discovery,fsm,inventory", "the server can run it, except in gst and platform");
      psql(SCHEMAS.map((s) => `drop function ${s}.qa_new()`).join(";"));

      const names = new Set(functions.map((fn) => fn.name));
      const stale = [...Object.keys(NOT_CUSTOMER_DATA), ...Object.keys(MIXED_ALLOWED)].filter((name) => !names.has(name));
      assertEqual(stale.join(", "), "", "every reviewed exception still names a callable function");

      console.log("Checking the sweep catches a careless new function...");
      psql(`
        create function core.qa_reads(p_business_id uuid) returns setof core.parties language sql security definer set search_path = core
          as 'select * from core.parties where business_id = p_business_id';
        create function core.qa_writes(p_item_id uuid) returns void language sql security definer set search_path = core
          as 'update core.items set name = ''pwned'' where id = p_item_id';
        create function core.qa_lists() returns setof uuid language sql security definer set search_path = core as 'select id from core.businesses';
        create function core.qa_broken(p_business_id uuid) returns void language plpgsql set search_path = core
          as 'begin raise exception ''bad arguments''; end';
        create function core.qa_unknown(p_something_new_id uuid) returns void language sql set search_path = core as 'select 1';
        grant execute on function core.qa_reads, core.qa_writes, core.qa_lists, core.qa_broken, core.qa_unknown to authenticated;
      `);
      const caught = attack(callableFunctions(psql).filter((fn) => fn.name.startsWith("core.qa_")), context);
      const caughtFor = (name, text) => caught.some((p) => p.includes(name) && p.includes(text));
      assertEqual(caughtFor("qa_reads", "leaks"), true, "one that returns another customer's rows");
      assertEqual(caughtFor("qa_writes", "wrote 1 row"), true, "one that changes another customer's row");
      assertEqual(caughtFor("qa_lists", "leaks"), true, "one that lists every customer");
      assertEqual(caughtFor("qa_broken", "not proven"), true, "one that only failed on its arguments");
      assertEqual(caughtFor("qa_unknown", "no value for parameter"), true, "one that takes a kind of id with no record here");

      console.log("Checking the functions this closed still work for those who need them...");
      for (const call of [
        `core.record_domain_event_attempt('${bob.ids["core.p_event_id"]}', 'processed')`,
        `core.replay_parked_events('${bob.business}', 'discovery')`,
        `core.recompute_document_totals('${bob.ids.p_document_id}')`,
      ]) {
        assertThrows(() => psqlAs(BOB, `select ${call}`), `no signed-in user can call ${call.split("(")[0]}`);
        psql(`begin; set local role service_role; select ${call}; rollback;`);
        console.log(`  ok: the server can call ${call.split("(")[0]}`);
      }
      const spend = `select core.consume_purchased_ai_credit('${bob.account}')`;
      assertThrows(() => psqlAs(ALICE, spend), "Alice can't spend Bob's purchased AI runs");
      assertEqual(psqlAs(BOB, spend), "t", "Bob can");
      assertEqual(psqlAs(STAFF[BOB], spend), "t", "so can Bob's staff, who belong to the business and not the account");
      assertEqual(psql(`set local role service_role; ${spend}`), "t", "so can the server");
      assertEqual(psql(`select remaining_runs from core.ai_credit_balances where account_id = '${bob.account}'`), "2", "and each spent exactly one");
      const order = psqlAs(BOB, `insert into core.documents (business_id, doc_type, source_module, party_id)
        values ('${bob.business}', 'sales_order', 'inventory', '${bob.ids.p_party_id}') returning id`);
      psqlAs(BOB, `insert into core.document_lines (business_id, document_id, item_id, quantity, unit_price) values ('${bob.business}', '${order}', '${bob.item}', 2, 50)`);
      assertEqual(psql(`select total_amount from core.documents where id = '${order}'`), "100.00", "adding a line still updates the document's total");

      psqlAs(ALICE, `select core.write_audit_log('${alice.business}', '${BOB}', 'e2e-qa.impersonated', 'business', '${bob.business}', null, null)`);
      assertEqual(
        psql(`select business_id || ' ' || actor_id from core.audit_log where action = 'e2e-qa.impersonated'`),
        `${alice.business} ${ALICE}`,
        "an audit entry naming Bob lands in Alice's own log, under Alice's name",
      );
    },
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
