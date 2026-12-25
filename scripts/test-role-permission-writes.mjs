#!/usr/bin/env node
/**
 * The database holds each staff role to its own permissions on invoices, orders, payments,
 * stock, products and customers (ARK-26, RBAC-19). Every role does its normal job from
 * start to finish, exactly as the screens do it, and is refused everything else when it
 * writes to the database directly.
 */
import { join } from "node:path";
import { withTestDatabase } from "./lib/rls-test-harness.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const id = (n) => `${String(n).repeat(8)}-${String(n).repeat(4)}-${String(n).repeat(4)}-${String(n).repeat(4)}-${String(n).repeat(12)}`;
const OWNER = id(1);
/** Built-in roles, then three custom ones each holding a single job's permissions. */
const STAFF = {
  sales_manager: id(2),
  warehouse_operator: id(3),
  procurement_manager: id(4),
  inventory_manager: id(5),
  accountant: id(6),
  technician: id(7),
  invoice_starter: id(8),
  payment_reverser: id(9),
};
const CUSTOM = {
  technician: ["business.view", "service.view", "jobs.edit"],
  invoice_starter: ["business.view", "service.view", "jobs.edit", "invoices.create"],
  payment_reverser: ["business.view", "service.view", "jobs.edit", "inventory.view", "payments.void"],
};

async function main() {
  await withTestDatabase({
    dbNamePrefix: "role_permission_writes_test",
    migrationsDir: join(ROOT, "supabase", "migrations"),
    stubFile: join(ROOT, "supabase", "tests", "local-stub.sql"),
    testFn: async ({ psql, psqlAs, assertEqual }) => {
      const REFUSED = /ERROR:.*(Your role doesn't allow|never deleted|starts as a draft|another kind|another document|Record received|permission denied|Missing [a-z_.]+ permission|row-level security)/;
      const as = (who) => (sql) => psqlAs(who === "owner" ? OWNER : STAFF[who], sql);
      // Row security refuses some changes by matching no row, so a single change says what it hit.
      const counted = (sql) => (/^(update|delete) [^;]*$/.test(sql) ? `${sql} returning 1` : sql);
      const can = (who, label, sql) => {
        try {
          const result = as(who)(counted(sql));
          if (counted(sql) !== sql && result === "") throw Object.assign(new Error(), { stderr: "no row changed" });
          console.log(`  ok: ${who} can ${label}`);
          return result;
        } catch (error) {
          throw new Error(`FAIL: ${who} should be able to ${label} -- ${String(error.stderr).split("\n").slice(0, 2).join(" ")}`);
        }
      };
      const cannot = (who, label, sql) => {
        let result;
        try {
          result = as(who)(counted(sql));
        } catch (error) {
          if (REFUSED.test(String(error.stderr))) return console.log(`  ok: ${who} can't ${label}`);
          throw new Error(`FAIL: ${who}, ${label}: failed for another reason -- ${error.stderr}`);
        }
        if (counted(sql) !== sql && result === "") return console.log(`  ok: ${who} can't ${label} (no row)`);
        throw new Error(`FAIL: ${who} was able to ${label}`);
      };
      const owner = as("owner");

      psql(`insert into auth.users (id, email) values ('${OWNER}', 'owner@example.com'),
        ${Object.entries(STAFF).map(([role, user]) => `('${user}', '${role}@example.com')`).join(", ")};`);
      const biz = psql(`insert into core.businesses (account_id, name) select account_id, 'Co' from core.account_members where user_id = '${OWNER}' returning id;`);
      psql(`
        insert into core.business_members (business_id, user_id, role) values ('${biz}', '${OWNER}', 'owner') on conflict do nothing;
        insert into core.licenses (account_id, business_id, module_key, status)
          select account_id, id, m, 'active' from core.businesses, unnest(array['inventory', 'fsm', 'gst']) m where id = '${biz}' on conflict do nothing;`);
      for (const [role, user] of Object.entries(STAFF)) {
        if (!CUSTOM[role]) {
          psql(`insert into core.business_members (business_id, user_id, role) values ('${biz}', '${user}', '${role}')`);
          continue;
        }
        psql(`
          with r as (insert into core.roles (business_id, key, name, role_type) values ('${biz}', '${role}', '${role}', 'custom') returning id),
            g as (insert into core.role_permission_grants (role_id, permission_key) select id, k from r, unnest('{${CUSTOM[role].join(",")}}'::text[]) k)
          insert into core.business_members (business_id, user_id, role, role_id) select '${biz}', '${user}', 'custom', id from r;`);
      }

      const warehouse = owner(`insert into inventory.warehouses (business_id, name, code) values ('${biz}', 'Main', 'MAIN') returning id;`);
      const shop = owner(`insert into inventory.warehouses (business_id, name, code) values ('${biz}', 'Shop', 'SHOP') returning id;`);
      const newDocument = (type, module, ref = {}) => `insert into core.documents (business_id, doc_type, source_module, source_ref, party_id)
        values ('${biz}', '${type}', '${module}', '${JSON.stringify(ref)}', '${party}') returning id;`;
      const newLine = (doc, quantity, price = 100) => `insert into core.document_lines (business_id, document_id, item_id, quantity, unit_price)
        values ('${biz}', '${doc}', '${item}', ${quantity}, ${price}) returning id;`;
      const movement = (type, quantity) => `insert into inventory.stock_movements (business_id, item_id, warehouse_id, type, quantity)
        values ('${biz}', '${item}', '${warehouse}', '${type}', ${quantity});`;
      const setStatus = (doc, status) => `update core.documents set status = '${status}' where id = '${doc}'`;
      const payment = (amount) => `insert into core.payments (business_id, party_id, method, amount) values ('${biz}', '${party}', 'bank', ${amount}) returning id;`;
      const onHand = () => owner(`select quantity from inventory.stock_levels where item_id = '${item}' and warehouse_id = '${warehouse}'`);

      console.log("Buying: procurement orders, the warehouse receives...");
      const party = can("procurement_manager", "add a supplier", `insert into core.parties (business_id, name) values ('${biz}', 'Acme') returning id;`);
      const item = can("inventory_manager", "add a product", `insert into core.items (business_id, name, sku, selling_price) values ('${biz}', 'Widget', 'W1', 100) returning id;`);
      const po = can("procurement_manager", "raise a purchase order", newDocument("purchase_order", "inventory", { warehouse_id: warehouse }));
      const poLine = can("procurement_manager", "add a line to it", newLine(po, 100));
      cannot("warehouse_operator", "approve it", setStatus(po, "approved"));
      can("procurement_manager", "approve it", setStatus(po, "approved"));
      cannot("warehouse_operator", "change what was ordered", `update core.document_lines set quantity = 500 where id = '${poLine}'`);
      cannot("warehouse_operator", "mark goods received without moving stock", `update core.document_lines set received_quantity = 5 where id = '${poLine}'`);
      can("warehouse_operator", "receive part of it", `select inventory.receive_purchase_order_item('${poLine}', 40)`);
      cannot("sales_manager", "receive the rest", `select inventory.receive_purchase_order_item('${poLine}', 1)`);
      can("warehouse_operator", "receive the rest", `select inventory.receive_purchase_order_item('${poLine}', 60)`);
      assertEqual(onHand(), "100.00", "receiving put the goods in stock");

      console.log("Stock itself...");
      for (const who of ["warehouse_operator", "sales_manager", "procurement_manager", "accountant", "technician"]) {
        cannot(who, "add stock directly", movement("inbound", 1000));
        cannot(who, "write off stock directly", movement("damage", 1));
      }
      can("inventory_manager", "record a stock movement", movement("adjustment", 5));
      for (const who of ["owner", "inventory_manager", "warehouse_operator"]) {
        cannot(who, "overwrite a stock count", `update inventory.stock_levels set quantity = 9999 where item_id = '${item}'`);
        cannot(who, "rewrite a past movement", `update inventory.stock_movements set quantity = 1 where item_id = '${item}'`);
        cannot(who, "delete a past movement", `delete from inventory.stock_movements where item_id = '${item}'`);
      }
      can("technician", "use parts on a job", `select inventory.adjust_stock_for_contract('${biz}', '${item}', '${warehouse}', 'outbound', 5, 'fsm.jobs:x')`);
      assertEqual(onHand(), "100.00", "only the allowed movements counted");

      console.log("Selling: sales confirms, the warehouse ships, sales invoices...");
      const so = can("sales_manager", "take a sales order", newDocument("sales_order", "inventory", { warehouse_id: warehouse }));
      can("sales_manager", "add a line to it", newLine(so, 10));
      cannot("warehouse_operator", "take a sales order", newDocument("sales_order", "inventory", { warehouse_id: warehouse }));
      cannot("sales_manager", "add an order that is already confirmed", `insert into core.documents (business_id, doc_type, source_module, party_id, status) values ('${biz}', 'sales_order', 'inventory', '${party}', 'confirmed')`);
      cannot("procurement_manager", "add a purchase order that is already approved", `insert into core.documents (business_id, doc_type, source_module, party_id, status) values ('${biz}', 'purchase_order', 'inventory', '${party}', 'approved')`);
      cannot("sales_manager", "raise an order the approval steps don't cover", newDocument("sales_order", "fsm"));
      cannot("warehouse_operator", "confirm it", `select inventory.confirm_sales_order('${so}')`);
      can("sales_manager", "confirm it", `select inventory.confirm_sales_order('${so}')`);
      cannot("warehouse_operator", "change its discount", `update core.documents set discount_amount = 500 where id = '${so}'`);
      can("warehouse_operator", "ship it", `select inventory.ship_sales_order('${so}')`);
      cannot("warehouse_operator", "invoice it", `select inventory.generate_sales_invoice('${so}')`);
      const invoice = can("sales_manager", "invoice it", `select inventory.generate_sales_invoice('${so}')`);
      assertEqual(owner(`select total_amount from core.documents where id = '${invoice}'`), "1000.00", "the invoice carries the order's total");

      console.log("Invoices...");
      const invoiceLine = owner(`select id from core.document_lines where document_id = '${invoice}'`);
      for (const who of ["warehouse_operator", "inventory_manager", "procurement_manager", "sales_manager", "technician"]) {
        cannot(who, "change an invoice", `update core.documents set total_amount = 1, notes = 'x' where id = '${invoice}'`);
        cannot(who, "change an invoice line", `update core.document_lines set unit_price = 1 where id = '${invoiceLine}'`);
        cannot(who, "remove an invoice line", `delete from core.document_lines where id = '${invoiceLine}'`);
        cannot(who, "mark an invoice paid", `update core.documents set payment_status = 'paid', status = 'paid' where id = '${invoice}'`);
        cannot(who, "record a payment", payment(1000));
      }
      cannot("warehouse_operator", "create an invoice", newDocument("invoice", "inventory"));
      cannot("sales_manager", "issue a credit note", `select inventory.create_credit_note('${invoice}', true, null, 'x', null)`);
      for (const who of ["owner", "accountant", "warehouse_operator"]) {
        cannot(who, "delete an issued invoice", `delete from core.documents where id = '${invoice}'`);
      }
      cannot("owner", "turn an invoice into an estimate", `update core.documents set doc_type = 'estimate' where id = '${invoice}'`);
      can("accountant", "edit an invoice", `update core.documents set notes = 'Net 30' where id = '${invoice}'`);
      const paid = can("accountant", "record a payment", payment(450));
      can("accountant", "put it against the invoice", `insert into core.payment_allocations (business_id, payment_id, document_id, amount) values ('${biz}', '${paid}', '${invoice}', 400)`);
      cannot("sales_manager", "put a payment against an invoice", `insert into core.payment_allocations (business_id, payment_id, document_id, amount) values ('${biz}', '${paid}', '${invoice}', 1)`);
      can("accountant", "mark it part paid", `update core.documents set payment_status = 'partially_paid' where id = '${invoice}'`);
      can("payment_reverser", "void the payment", `select core.void_payment('${paid}', 'cheque bounced')`);
      can("payment_reverser", "bring the invoice's status back", `update inventory.sales_invoices set payment_status = 'unpaid' where id = '${invoice}'`);
      cannot("payment_reverser", "change anything else on it", `update core.documents set notes = 'x' where id = '${invoice}'`);

      console.log("Returns: the warehouse opens one, sales approves it...");
      const ret = can("warehouse_operator", "open a draft return", `insert into inventory.sales_returns (org_id, sales_order_id) values ('${biz}', '${so}') returning id;`);
      can("warehouse_operator", "list what came back", `insert into inventory.sales_return_items (org_id, sales_return_id, product_id, quantity, unit_price, restock, is_damaged) values ('${biz}', '${ret}', '${item}', 2, 100, true, false)`);
      cannot("warehouse_operator", "approve it", `select inventory.approve_sales_return('${ret}')`);
      can("sales_manager", "approve it, which restocks and credits the customer", `select inventory.approve_sales_return('${ret}')`);
      assertEqual(owner(`select count(*) from core.documents where doc_type = 'credit_note' and source_ref ->> 'sales_invoice_id' = '${invoice}'`), "1", "the return issued one credit note");
      cannot("warehouse_operator", "change an approved return", `update core.document_lines set quantity = 9 where document_id = '${ret}'`);
      can("sales_manager", "complete it", `update inventory.sales_returns set status = 'completed', completed_at = now() where id = '${ret}'`);
      can("accountant", "credit the rest of the invoice", `select inventory.create_credit_note('${invoice}', true, null, 'Goodwill', null)`);

      console.log("Transfers...");
      const transfer = can("inventory_manager", "raise a transfer", `insert into inventory.stock_transfers (business_id, transfer_number, source_warehouse_id, destination_warehouse_id) values ('${biz}', 'T1', '${warehouse}', '${shop}') returning id;`);
      const transferItem = can("inventory_manager", "add an item to it", `insert into inventory.stock_transfer_items (business_id, stock_transfer_id, item_id, quantity) values ('${biz}', '${transfer}', '${item}', 10) returning id;`);
      cannot("warehouse_operator", "change the quantity", `update inventory.stock_transfer_items set quantity = 50 where id = '${transferItem}'`);
      cannot("warehouse_operator", "redirect it", `update inventory.stock_transfers set destination_warehouse_id = '${warehouse}' where id = '${transfer}'`);
      can("inventory_manager", "approve and ship it", `update inventory.stock_transfers set status = 'requested' where id = '${transfer}'; update inventory.stock_transfers set status = 'approved' where id = '${transfer}'; select inventory.ship_stock_transfer('${transfer}')`);
      cannot("warehouse_operator", "mark items received without moving stock", `update inventory.stock_transfer_items set received_quantity = 10 where id = '${transferItem}'`);
      can("warehouse_operator", "receive part of it", `select inventory.receive_stock_transfer_item('${transferItem}', 4, 1)`);
      cannot("sales_manager", "receive the rest", `select inventory.receive_stock_transfer_item('${transferItem}', 1, 0)`);
      can("warehouse_operator", "receive the rest", `select inventory.receive_stock_transfer_item('${transferItem}', 5, 0)`);

      console.log("Service and supplier bills...");
      const draft = can("invoice_starter", "start an invoice from a job", newDocument("invoice", "fsm", { job_id: "x" }));
      const draftLine = can("invoice_starter", "copy the charges in", newLine(draft, 1));
      can("invoice_starter", "work out the tax on their own draft", `update core.document_lines set cgst_amount = 9, sgst_amount = 9 where id = '${draftLine}'`);
      const ownersDraft = owner(newDocument("invoice", "fsm", { job_id: "y" }));
      cannot("invoice_starter", "add to someone else's draft", newLine(ownersDraft, 1));
      cannot("technician", "start an invoice", newDocument("invoice", "fsm", { job_id: "z" }));
      cannot("technician", "write an estimate", newDocument("estimate", "fsm"));
      const bill = can("accountant", "enter a supplier bill", newDocument("supplier_bill", "gst"));
      can("accountant", "add a line to it", newLine(bill, 1));
      cannot("procurement_manager", "enter a supplier bill", newDocument("supplier_bill", "gst"));

      console.log("Products and customers...");
      cannot("warehouse_operator", "change a price", `update core.items set selling_price = 1 where id = '${item}'`);
      cannot("sales_manager", "change a price", `update core.items set selling_price = 1 where id = '${item}'`);
      cannot("warehouse_operator", "rename a customer", `update core.parties set name = 'x' where id = '${party}'`);
      cannot("warehouse_operator", "change a customer's GSTIN", `insert into core.tax_identities (business_id, party_id, gstin) values ('${biz}', '${party}', '29ABCDE1234F1Z5')`);
      cannot("technician", "rename a customer", `update core.parties set name = 'x' where id = '${party}'`);
      cannot("technician", "change a customer's GSTIN", `insert into core.tax_identities (business_id, party_id, gstin) values ('${biz}', '${party}', '29ABCDE1234F1Z5')`);
      cannot("sales_manager", "add a warehouse", `insert into inventory.warehouses (business_id, name, code) values ('${biz}', 'X', 'X')`);
      can("sales_manager", "rename a customer", `update core.parties set name = 'Acme Ltd' where id = '${party}'`);

      console.log("The app's own jobs are not affected...");
      psql(`set role service_role; insert into core.documents (business_id, doc_type, source_module, party_id, created_by) values ('${biz}', 'estimate', 'fsm', '${party}', '${OWNER}')`);
      console.log("  ok: a background job can still write");
    },
  });
}

main().catch((error) => {
  console.error(error.stderr || error.message || error);
  process.exit(1);
});
