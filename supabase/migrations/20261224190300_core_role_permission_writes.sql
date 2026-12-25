-- ARK-26 (RBAC-19, ADR-8) -- the database checks the role's permission on invoices, orders,
-- payments, stock, products and customers, not only the screens.
--
-- Until now the write policies on these tables asked "may this person change anything in
-- this business?". The screens asked for the exact permission, but someone signed in with,
-- say, the Warehouse Operator role could go round them and change an invoice total or add
-- stock by writing to the database directly.
--
-- These rules are BEFORE triggers rather than row policies, for three reasons: a policy
-- can't see which columns change (a warehouse operator ships an order, which changes its
-- status, but may not change its price); a policy that refuses an update reports "0 rows"
-- instead of an error; and the row policies stay as they are, as the first check.
--
-- They bind signed-in people only (current_user = 'authenticated'). The app's own jobs run
-- as service_role, and database functions that bypass row security (recomputing totals,
-- applying a stock movement, voiding a payment) make their own checks.

-- ---------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------

-- Refuses unless the caller's role in the business holds one of the permissions.
create function core.require_any_permission(p_business_id uuid, p_keys text[])
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if not exists (select 1 from unnest(p_keys) k where core.has_permission(p_business_id, k)) then
    raise exception 'Your role doesn''t allow this change.'
      using errcode = '42501', detail = 'Needs one of: ' || array_to_string(p_keys, ', ');
  end if;
end;
$$;

-- Whether the current statement was run by the named inventory function, read from
-- PostgreSQL's own call stack. A caller can't fake it: signed-in people can't create
-- functions, and it doesn't rest on a setting they could change. It lets a role receive
-- goods against a purchase order without letting it write any stock movement it likes.
create function core.called_from_inventory(p_function text)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
declare
  v_stack text;
begin
  get diagnostics v_stack = pg_context;
  return v_stack ~ ('(^|\n)PL/pgSQL function (inventory\.)?' || p_function || '\([^\n]*\) line [0-9]+ at ');
end;
$$;

-- Who may change a document of each type. Creating, approving, shipping, cancelling and
-- paying are treated separately below.
create function core.document_edit_permissions(p_doc_type text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case p_doc_type
    when 'estimate' then array['estimates.edit']
    when 'sales_order' then array['sales_orders.edit']
    when 'purchase_order' then array['purchase_orders.edit']
    when 'sales_return' then array['sales_returns.create']
    when 'invoice' then array['invoices.edit']
    when 'proforma_invoice' then array['invoices.create', 'invoices.edit']
    when 'credit_note' then array['invoices.cancel']
    when 'debit_note' then array['invoices.edit', 'invoices.cancel']
    when 'supplier_bill' then array['gst.journal.create']
    when 'supplier_credit' then array['gst.journal.create']
    else '{}'::text[]
  end;
$$;

-- ---------------------------------------------------------------------------------------
-- Invoices, orders, estimates, bills
-- ---------------------------------------------------------------------------------------

create function core.enforce_document_permissions()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  -- Columns that move with a document's progress; everything else is its content.
  c_progress constant text[] := array['status', 'payment_status', 'updated_at'];
  c_return_progress constant text[] := array['approved_by', 'approved_at', 'credit_note_id', 'completed_at', 'cancelled_at'];
  v_edit text[];
  v_old jsonb;
  v_new jsonb;
begin
  if current_user <> 'authenticated' then
    return coalesce(new, old);
  end if;

  if tg_op = 'DELETE' then
    if old.doc_type in ('invoice', 'credit_note', 'debit_note', 'supplier_bill', 'supplier_credit')
       and (old.status <> 'draft' or old.number is not null) then
      raise exception 'An issued document is never deleted. Cancel it with a credit note instead.' using errcode = '42501';
    end if;
    perform core.require_any_permission(old.business_id, case old.doc_type
      when 'sales_order' then array['sales_orders.delete']
      when 'purchase_order' then array['purchase_orders.delete']
      when 'sales_return' then array['sales_returns.delete']
      else core.document_edit_permissions(old.doc_type) end);
    return old;
  end if;

  v_edit := core.document_edit_permissions(new.doc_type);

  if tg_op = 'INSERT' then
    -- These are approved, confirmed and shipped by changing their status, which has its own
    -- permissions (enforce_inventory_document_status_transition), so they start as drafts.
    if new.doc_type in ('sales_order', 'purchase_order', 'sales_return')
       and (new.status <> 'draft' or new.source_module <> 'inventory') then
      raise exception 'A new order or return starts as a draft.' using errcode = '42501';
    end if;
    if new.doc_type = 'credit_note' and core.called_from_inventory('approve_sales_return') then
      perform core.require_any_permission(new.business_id, array['sales_returns.approve']);
    elsif new.doc_type = 'invoice' then
      perform core.require_any_permission(new.business_id, array['invoices.create', 'invoices.edit']);
    elsif new.doc_type = 'sales_return' then
      -- Goods come back to whoever ships them, so they may open a draft return too.
      -- Approving it, which moves stock and money, keeps its own permission.
      perform core.require_any_permission(new.business_id, v_edit || array['sales_orders.ship']);
    else
      perform core.require_any_permission(new.business_id, v_edit);
    end if;
    return new;
  end if;

  if new.business_id <> old.business_id or new.doc_type <> old.doc_type or new.source_module <> old.source_module then
    raise exception 'A document can''t be turned into another kind or moved to another business.' using errcode = '42501';
  end if;

  -- Someone who may create invoices but not edit them can still finish their own draft. A
  -- number means it has been issued, whatever its status says.
  if new.doc_type = 'invoice' and old.status = 'draft' and old.number is null and old.created_by = auth.uid() then
    v_edit := v_edit || array['invoices.create'];
  end if;

  v_old := to_jsonb(old) - c_progress;
  v_new := to_jsonb(new) - c_progress;
  if new.doc_type = 'sales_return' then
    v_old := v_old || jsonb_build_object('source_ref', jsonb_strip_nulls((v_old -> 'source_ref') - c_return_progress));
    v_new := v_new || jsonb_build_object('source_ref', jsonb_strip_nulls((v_new -> 'source_ref') - c_return_progress));
  end if;
  if v_new is distinct from v_old then
    perform core.require_any_permission(new.business_id, v_edit);
  end if;

  if new.status is distinct from old.status then
    if new.doc_type in ('sales_order', 'purchase_order', 'sales_return') then
      null; -- enforce_inventory_document_status_transition() decides, step by step
    elsif new.doc_type = 'invoice' and 'voided' in (new.status, old.status) then
      perform core.require_any_permission(new.business_id, array['invoices.cancel']);
    elsif new.doc_type = 'invoice' and old.status in ('paid', 'partially_paid') then
      -- Voiding a payment moves its invoice back.
      perform core.require_any_permission(new.business_id, v_edit || array['payments.void']);
    else
      perform core.require_any_permission(new.business_id, v_edit);
    end if;
  end if;

  if new.payment_status is distinct from old.payment_status then
    perform core.require_any_permission(new.business_id,
      v_edit || case when new.doc_type = 'invoice'
        then array['payments.void', 'invoices.cancel', 'sales_returns.approve'] else '{}'::text[] end);
  end if;
  return new;
end;
$$;
create trigger documents_enforce_permissions before insert or update or delete on core.documents
  for each row execute function core.enforce_document_permissions();

create function core.enforce_document_line_permissions()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_line core.document_lines := coalesce(new, old);
  v_doc record;
  v_allowed text[];
begin
  if current_user <> 'authenticated' then
    return v_line;
  end if;
  if tg_op = 'UPDATE' and (new.document_id <> old.document_id or new.business_id <> old.business_id) then
    raise exception 'A line can''t be moved to another document.' using errcode = '42501';
  end if;

  select doc_type, status, number, created_by into v_doc from core.documents where id = v_line.document_id;
  if not found then
    return v_line; -- enforce_document_line_business_id() and the foreign key refuse it
  end if;

  -- Received quantities change only by receiving goods, which also moves the stock.
  if (tg_op = 'INSERT' and new.received_quantity <> 0)
     or (tg_op = 'UPDATE' and new.received_quantity <> old.received_quantity) then
    if not core.called_from_inventory('receive_purchase_order_item') then
      raise exception 'Record received goods on the purchase order instead.' using errcode = '42501';
    end if;
    perform core.require_any_permission(v_line.business_id, array['purchase_orders.receive']);
    if tg_op = 'UPDATE' and to_jsonb(new) - 'received_quantity' = to_jsonb(old) - 'received_quantity' then
      return new;
    end if;
  end if;

  v_allowed := core.document_edit_permissions(v_doc.doc_type);
  if v_doc.doc_type = 'invoice'
     and (core.called_from_inventory('generate_sales_invoice')
          or (v_doc.status = 'draft' and v_doc.number is null and v_doc.created_by = auth.uid())) then
    v_allowed := v_allowed || array['invoices.create'];
  elsif v_doc.doc_type = 'sales_return' and v_doc.status = 'draft' then
    v_allowed := v_allowed || array['sales_orders.ship'];
  end if;
  perform core.require_any_permission(v_line.business_id, v_allowed);
  return v_line;
end;
$$;
create trigger document_lines_enforce_permissions before insert or update or delete on core.document_lines
  for each row execute function core.enforce_document_line_permissions();

-- ---------------------------------------------------------------------------------------
-- Payments: whoever records them for customers (invoices.edit) or suppliers (Finance).
-- Voiding stays with core.void_payment().
-- ---------------------------------------------------------------------------------------

create function core.enforce_payment_allocation_permissions()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_doc_type text;
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  select doc_type into v_doc_type from core.documents where id = new.document_id;
  perform core.require_any_permission(new.business_id, case
    when v_doc_type in ('supplier_bill', 'supplier_credit', 'purchase_order') then array['gst.journal.create']
    else array['invoices.edit'] end);
  return new;
end;
$$;
create trigger payment_allocations_enforce_permissions before insert or update on core.payment_allocations
  for each row execute function core.enforce_payment_allocation_permissions();

-- ---------------------------------------------------------------------------------------
-- Tables where a list of permissions covers every change. Arguments, each comma-separated:
-- who may add, who may change, who may delete (each the same as the one before if left out).
-- ---------------------------------------------------------------------------------------

create function core.enforce_write_permission()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user = 'authenticated' then
    if tg_op = 'DELETE' then
      perform core.require_any_permission(old.business_id, string_to_array(coalesce(tg_argv[2], tg_argv[1], tg_argv[0]), ','));
    elsif tg_op = 'UPDATE' then
      perform core.require_any_permission(new.business_id, string_to_array(coalesce(tg_argv[1], tg_argv[0]), ','));
    else
      perform core.require_any_permission(new.business_id, string_to_array(tg_argv[0], ','));
    end if;
  end if;
  return coalesce(new, old);
end;
$$;

create trigger payments_enforce_permissions before insert or update on core.payments
  for each row execute function core.enforce_write_permission('invoices.edit,gst.journal.create');

-- Customers, suppliers, leads and investors are one shared table, so adding one is open to
-- everyone whose job meets new contacts. Left out: warehouse, receiving, approving and
-- reporting roles. Changing one is for whoever looks after customers, suppliers, leads or
-- investors; GSTINs, addresses and supplier terms, which end up on invoices, are for whoever
-- edits customers and suppliers.
do $$
declare
  c_contacts constant text := 'customers.edit,suppliers.edit,sales_orders.edit,purchase_orders.edit,invoices.edit,'
    || 'leads.manage,crm_opportunities.manage,crm_messages.send,activities.manage,'
    || 'opportunities.edit,estimates.edit,jobs.edit,assessments.manage,schedule.manage,'
    || 'discovery.manage,marketing.manage,funding.manage,gst.journal.create,settings.manage';
  c_contacts_change constant text := 'customers.edit,suppliers.edit,leads.manage,crm_opportunities.manage,opportunities.edit,discovery.manage,funding.manage';
  c_invoice_details constant text := 'customers.edit,suppliers.edit';
  c_contacts_delete constant text := 'customers.delete,suppliers.delete,customers.edit,suppliers.edit,discovery.manage,funding.manage';
  -- Estimates, Service charges and Discovery offerings add products too. Changing one
  -- (its price, tax rate or HSN code) is for whoever keeps the list or writes the charges.
  c_items_change constant text := 'inventory.edit,estimates.edit,invoices.edit';
  c_items constant text := c_items_change || ',opportunities.edit,discovery.manage';
  c_items_delete constant text := 'inventory.delete,inventory.edit';
  t text;
begin
  foreach t in array array['parties', 'party_roles', 'party_contacts'] loop
    execute format('create trigger %I before insert or update or delete on core.%I for each row execute function core.enforce_write_permission(%L, %L, %L)',
      t || '_enforce_permissions', t, c_contacts, c_contacts_change, c_contacts_delete);
  end loop;
  foreach t in array array['party_supplier_attrs', 'tax_identities', 'addresses'] loop
    execute format('create trigger %I before insert or update or delete on core.%I for each row execute function core.enforce_write_permission(%L)',
      t || '_enforce_permissions', t, c_invoice_details);
  end loop;
  foreach t in array array['items', 'item_categories', 'item_inventory_attrs'] loop
    execute format('create trigger %I before insert or update or delete on core.%I for each row execute function core.enforce_write_permission(%L, %L, %L)',
      t || '_enforce_permissions', t, c_items, c_items_change, c_items_delete);
  end loop;
end;
$$;

create trigger warehouses_enforce_permissions before insert or update or delete on inventory.warehouses
  for each row execute function core.enforce_write_permission('inventory.edit', 'inventory.edit', 'inventory.delete');
create trigger alerts_enforce_permissions before insert or update or delete on inventory.alerts
  for each row execute function core.enforce_write_permission('alerts.manage', 'alerts.manage', 'alerts.delete');
create trigger sales_return_lines_stock_enforce_permissions before insert or update or delete on inventory.sales_return_lines_stock
  for each row execute function core.enforce_write_permission('sales_returns.create,sales_orders.ship', 'sales_returns.create', 'sales_returns.create,sales_returns.delete');

-- ---------------------------------------------------------------------------------------
-- Stock
-- ---------------------------------------------------------------------------------------

-- Counts follow from movements (apply_stock_movement) and movements are a ledger: a wrong
-- one is corrected with another. Nothing in the app writes either of these directly.
revoke insert, update, delete on inventory.stock_levels from anon, authenticated;
revoke update, delete on inventory.stock_movements from anon, authenticated;

create function inventory.enforce_stock_movement_permissions()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  -- Written as part of a step in an order, return or transfer: that step's permission.
  -- Written on its own (Record movement): inventory.edit.
  perform core.require_any_permission(new.business_id, case
    when core.called_from_inventory('confirm_sales_order') then array['sales_orders.confirm']
    when core.called_from_inventory('ship_sales_order') then array['sales_orders.ship']
    when core.called_from_inventory('cancel_sales_order') then array['sales_orders.cancel']
    when core.called_from_inventory('approve_sales_return') then array['sales_returns.approve']
    when core.called_from_inventory('receive_purchase_order_item') then array['purchase_orders.receive']
    when core.called_from_inventory('ship_stock_transfer') then array['stock_transfers.approve']
    when core.called_from_inventory('receive_stock_transfer_item') then array['stock_transfers.receive']
    when core.called_from_inventory('cancel_stock_transfer') then array['stock_transfers.cancel']
    when core.called_from_inventory('adjust_stock_for_contract') then array['jobs.edit', 'inventory.edit']
    else array['inventory.edit'] end);
  return new;
end;
$$;
create trigger stock_movements_enforce_permissions before insert on inventory.stock_movements
  for each row execute function inventory.enforce_stock_movement_permissions();

create function inventory.enforce_stock_transfer_permissions()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  c_progress constant text[] := array['status', 'updated_at', 'approved_by', 'shipped_at', 'received_at', 'completed_at', 'cancelled_at'];
begin
  if current_user <> 'authenticated' then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    perform core.require_any_permission(old.business_id, array['stock_transfers.delete']);
    return old;
  end if;
  if tg_op = 'INSERT' and new.status <> 'draft' then
    raise exception 'A new stock transfer starts as a draft.' using errcode = '42501';
  end if;
  -- Each status has its own permission (enforce_stock_transfer_status_transition).
  if tg_op = 'INSERT' or to_jsonb(new) - c_progress is distinct from to_jsonb(old) - c_progress then
    perform core.require_any_permission(new.business_id, array['stock_transfers.edit']);
  end if;
  return new;
end;
$$;
create trigger stock_transfers_enforce_permissions before insert or update or delete on inventory.stock_transfers
  for each row execute function inventory.enforce_stock_transfer_permissions();

create function inventory.enforce_stock_transfer_item_permissions()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  c_received constant text[] := array['received_quantity', 'damaged_quantity'];
  v_row inventory.stock_transfer_items := coalesce(new, old);
begin
  if current_user <> 'authenticated' then
    return v_row;
  end if;
  if (tg_op = 'INSERT' and (new.received_quantity <> 0 or new.damaged_quantity <> 0))
     or (tg_op = 'UPDATE' and (new.received_quantity, new.damaged_quantity) is distinct from (old.received_quantity, old.damaged_quantity)) then
    if not core.called_from_inventory('receive_stock_transfer_item') then
      raise exception 'Record received stock on the transfer instead.' using errcode = '42501';
    end if;
    perform core.require_any_permission(v_row.business_id, array['stock_transfers.receive']);
    if tg_op = 'UPDATE' and to_jsonb(new) - c_received = to_jsonb(old) - c_received then
      return new;
    end if;
  end if;
  perform core.require_any_permission(v_row.business_id, array['stock_transfers.edit']);
  return v_row;
end;
$$;
create trigger stock_transfer_items_enforce_permissions before insert or update or delete on inventory.stock_transfer_items
  for each row execute function inventory.enforce_stock_transfer_item_permissions();

-- Trigger functions are never called on their own; the helpers run as the signed-in caller.
revoke execute on function core.enforce_document_permissions() from public, anon, authenticated;
revoke execute on function core.enforce_document_line_permissions() from public, anon, authenticated;
revoke execute on function core.enforce_payment_allocation_permissions() from public, anon, authenticated;
revoke execute on function core.enforce_write_permission() from public, anon, authenticated;
revoke execute on function inventory.enforce_stock_movement_permissions() from public, anon, authenticated;
revoke execute on function inventory.enforce_stock_transfer_permissions() from public, anon, authenticated;
revoke execute on function inventory.enforce_stock_transfer_item_permissions() from public, anon, authenticated;
revoke execute on function core.require_any_permission(uuid, text[]) from public, anon;
revoke execute on function core.called_from_inventory(text) from public, anon;
revoke execute on function core.document_edit_permissions(text) from public, anon;
grant execute on function core.require_any_permission(uuid, text[]) to authenticated, service_role;
grant execute on function core.called_from_inventory(text) to authenticated, service_role;
grant execute on function core.document_edit_permissions(text) to authenticated, service_role;
