-- ARK-58, ARK-59, ARK-60, ARK-62: dates on the business's own calendar, stock released only by
-- the job that reserved it, and an invoice number used once. Functions, triggers and three
-- column defaults only: no stored figure is changed.

-- ---------------------------------------------------------------------------
-- 1. ARK-58: today on the business's calendar. `current_date` is the server's (UTC), which is
--    still yesterday in India until 05:30, so an early invoice, payment or expense got the wrong
--    date -- and on 1 April, a number from the wrong financial year.
-- ---------------------------------------------------------------------------
create function core.business_today(p_business_id uuid)
returns date
language plpgsql
stable
set search_path = core
as $$
declare
  _zone text;
begin
  select timezone into _zone from core.business_settings where business_id = p_business_id;
  begin
    return (now() at time zone coalesce(nullif(_zone, ''), 'Asia/Kolkata'))::date;
  exception when invalid_parameter_value then
    return (now() at time zone 'Asia/Kolkata')::date;
  end;
end;
$$;
revoke execute on function core.business_today(uuid) from public, anon;
grant execute on function core.business_today(uuid) to authenticated, service_role;

create function core.set_business_doc_date() returns trigger
language plpgsql set search_path = core as $$
begin
  new.doc_date := coalesce(new.doc_date, core.business_today(new.business_id));
  return new;
end;
$$;
create function core.set_business_payment_date() returns trigger
language plpgsql set search_path = core as $$
begin
  new.payment_date := coalesce(new.payment_date, core.business_today(new.business_id));
  return new;
end;
$$;
create function fsm.set_business_incurred_on() returns trigger
language plpgsql set search_path = fsm, core as $$
begin
  new.incurred_on := coalesce(new.incurred_on, core.business_today(new.business_id));
  return new;
end;
$$;
revoke execute on function core.set_business_doc_date() from public, anon, authenticated;
revoke execute on function core.set_business_payment_date() from public, anon, authenticated;
revoke execute on function fsm.set_business_incurred_on() from public, anon, authenticated;

alter table core.documents alter column doc_date drop default;
alter table core.payments alter column payment_date drop default;
alter table fsm.expenses alter column incurred_on drop default;

-- Named to run before each table's other insert triggers, which run in name order.
create trigger a_business_date before insert on core.documents
  for each row execute function core.set_business_doc_date();
create trigger a_business_date before insert on core.payments
  for each row execute function core.set_business_payment_date();
create trigger a_business_date before insert on fsm.expenses
  for each row execute function fsm.set_business_incurred_on();

-- The functions that date a record or pick its financial year. Each has exactly one
-- `current_date`; anything else means the function isn't the one this was written for.
do $$
declare
  _f record;
  _def text;
begin
  for _f in
    select * from (values
      ('core.next_number(uuid,text,text)', 'p_business_id'),
      ('core.next_number_for_api(uuid,text,text)', 'p_business_id'),
      ('inventory.debit_notes_instead_of_insert()', 'new.org_id'),
      ('inventory.sales_returns_instead_of_insert()', 'new.org_id'),
      ('inventory.purchase_orders_instead_of_insert()', 'new.org_id'),
      ('inventory.credit_notes_instead_of_insert()', 'new.org_id'),
      ('inventory.sales_invoices_instead_of_insert()', 'new.org_id'),
      ('inventory.proforma_invoices_instead_of_insert()', 'new.org_id'),
      ('inventory.sales_orders_instead_of_insert()', 'new.org_id'),
      ('inventory.create_credit_note(uuid,boolean,numeric,text,uuid)', '_invoice.business_id')
    ) as t(signature, business)
  loop
    _def := pg_get_functiondef(_f.signature::regprocedure);
    if (length(_def) - length(replace(_def, 'current_date', ''))) / length('current_date') <> 1 then
      raise exception '% does not have exactly one current_date', _f.signature;
    end if;
    execute replace(_def, 'current_date', format('core.business_today(%s)', _f.business));
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. ARK-59, ARK-60: what a job (or any other reference) still holds reserved. A job released
--    its whole planned quantity whether or not it had reserved it, which freed stock another
--    job was holding.
-- ---------------------------------------------------------------------------
create function inventory.reserved_for_reference(_business_id uuid, _reference text)
returns table (item_id uuid, warehouse_id uuid, quantity numeric)
language sql
stable
set search_path = inventory
as $$
  -- `<reference>:<step>` counts too: Service used to record a job's returns that way.
  select m.item_id, m.warehouse_id, sum(case m.type when 'reserve' then m.quantity else -m.quantity end)
  from inventory.stock_movements m
  where m.business_id = _business_id
    and m.type in ('reserve', 'unreserve')
    and (m.reference = _reference or starts_with(m.reference, _reference || ':'))
  group by m.item_id, m.warehouse_id
  having sum(case m.type when 'reserve' then m.quantity else -m.quantity end) > 0;
$$;
revoke execute on function inventory.reserved_for_reference(uuid, text) from public, anon;
grant execute on function inventory.reserved_for_reference(uuid, text) to authenticated;

create or replace function inventory.adjust_stock_for_contract(
  _business_id uuid,
  _item_id uuid,
  _warehouse_id uuid,
  _movement_type inventory.movement_type,
  _quantity numeric,
  _reference text default null
)
returns uuid
language plpgsql
set search_path = inventory, core
as $$
declare
  _movement_id uuid;
  _level record;
  _available numeric;
  _held numeric := 0;
begin
  if _movement_type not in ('reserve', 'unreserve', 'outbound') then
    raise exception 'adjust_stock_for_contract only supports reserve/unreserve/outbound, got %', _movement_type;
  end if;
  if _quantity is null or _quantity <= 0 then
    raise exception 'Quantity must be positive';
  end if;

  -- One change at a time per item and warehouse, so two callers can't both pass the checks.
  perform pg_advisory_xact_lock(hashtextextended(_item_id::text || _warehouse_id::text, 0));

  if _reference is not null then
    select coalesce(sum(r.quantity), 0) into _held
    from inventory.reserved_for_reference(_business_id, _reference) r
    where r.item_id = _item_id and r.warehouse_id = _warehouse_id;

    if _movement_type = 'unreserve' and _held < _quantity then
      raise exception 'Cannot release more than is reserved for this: releasing %, only % reserved', _quantity, _held;
    end if;
    -- Using up stock draws on what was reserved for the same thing first.
    if _movement_type = 'outbound' and _held > 0 then
      insert into inventory.stock_movements (business_id, item_id, warehouse_id, type, quantity, reference, notes, created_by)
      values (_business_id, _item_id, _warehouse_id, 'unreserve', least(_held, _quantity), _reference, 'Adjusted via module contract', auth.uid());
    end if;
  end if;

  select quantity, reserved, damaged, expired into _level
  from inventory.stock_levels where item_id = _item_id and warehouse_id = _warehouse_id;

  _available := coalesce(_level.quantity, 0) - coalesce(_level.reserved, 0)
    - coalesce(_level.damaged, 0) - coalesce(_level.expired, 0);

  if _movement_type = 'reserve' and _available < _quantity then
    raise exception 'Not enough available stock to reserve: need %, have %', _quantity, _available;
  elsif _movement_type = 'outbound' and _available < _quantity then
    raise exception 'Not enough available stock to consume: need %, have %', _quantity, _available;
  elsif _movement_type = 'unreserve' and coalesce(_level.reserved, 0) < _quantity then
    raise exception 'Cannot release more than is reserved: releasing %, only % reserved', _quantity, coalesce(_level.reserved, 0);
  end if;

  insert into inventory.stock_movements (business_id, item_id, warehouse_id, type, quantity, reference, notes, created_by)
  values (_business_id, _item_id, _warehouse_id, _movement_type, _quantity, _reference, 'Adjusted via module contract', auth.uid())
  returning id into _movement_id;

  return _movement_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. ARK-62: issuing a Service invoice takes its number and marks it issued in one step, once.
--    Two clicks used to take two numbers, and the second replaced the first on the invoice.
-- ---------------------------------------------------------------------------
create function fsm.issue_invoice(p_business_id uuid, p_invoice_id uuid, p_cost_of_goods numeric default null)
returns text
language plpgsql
set search_path = fsm, core
as $$
declare
  _status text;
  _number text;
begin
  select status into _status from core.documents
  where id = p_invoice_id and business_id = p_business_id and doc_type = 'invoice' and source_module = 'fsm'
  for update;
  if not found then
    raise exception 'Invoice not found';
  end if;
  -- Already issued by the other click: nothing to do, and no number used.
  if _status <> 'draft' then
    return null;
  end if;

  _number := core.next_number(p_business_id, 'invoice', 'INV');
  update core.documents
  set status = 'issued',
      number = _number,
      doc_date = core.business_today(p_business_id),
      source_ref = case when p_cost_of_goods is null then source_ref
                        else coalesce(source_ref, '{}'::jsonb) || jsonb_build_object('cost_of_goods', p_cost_of_goods) end
  where id = p_invoice_id;
  return _number;
end;
$$;
revoke execute on function fsm.issue_invoice(uuid, uuid, numeric) from public, anon;
grant execute on function fsm.issue_invoice(uuid, uuid, numeric) to authenticated;
