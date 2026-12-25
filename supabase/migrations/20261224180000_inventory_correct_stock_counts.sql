-- ARK-31: stock counts that went wrong (extends SP-3b and SP-7d).
--
-- 1. A product on two lines of one order was checked line by line, so 8 + 8 passed
--    against 10 in stock and reserved 16. Orders, transfers and returns now add a
--    product's lines together before checking.
-- 2. Damaged goods coming back (a return, or a transfer received damaged) were added to
--    damaged but not to on hand. Available is on hand less damaged, so good stock fell.
--    They now count in both, which leaves available unchanged. 'damage' itself still
--    only flags units already on hand.
-- 3. Reserving or shipping a transfer is refused if it would take available below zero.
--    The check runs under the stock row's lock, so two orders confirmed at the same
--    moment cannot both take the last units, whichever path reserves them.
-- 4. Low-stock alerts look at usable units (on hand less damaged and expired), so damaged
--    goods coming back do not clear an alert.
--
-- No stored stock figure is changed. Existing grants carry over with create or replace.

alter type inventory.movement_type add value if not exists 'return_damaged';

create or replace function inventory.apply_stock_movement()
returns trigger
language plpgsql
security definer
set search_path = inventory
as $$
declare
  qty_delta numeric := 0;
  reserved_delta numeric := 0;
  damaged_delta numeric := 0;
  expired_delta numeric := 0;
  in_transit_delta numeric := 0;
  _available numeric;
begin
  case new.type
    when 'reserve' then reserved_delta := new.quantity;
    when 'unreserve' then reserved_delta := -new.quantity;
    when 'damage' then damaged_delta := new.quantity;
    when 'expired' then expired_delta := new.quantity;
    -- Stock transfers: xfer_ship/xfer_cancel_ship post against the source
    -- warehouse's row, xfer_arrive/xfer_receive*/xfer_cancel_arrive against the
    -- destination's -- the RPCs below insert each half of a transition against
    -- the correct warehouse.
    when 'xfer_ship' then qty_delta := -new.quantity;
    when 'xfer_cancel_ship' then qty_delta := new.quantity;
    when 'xfer_arrive' then in_transit_delta := new.quantity;
    when 'xfer_cancel_arrive' then in_transit_delta := -new.quantity;
    when 'xfer_receive' then
      qty_delta := new.quantity;
      in_transit_delta := -new.quantity;
    when 'xfer_receive_damaged' then
      qty_delta := new.quantity;
      damaged_delta := new.quantity;
      in_transit_delta := -new.quantity;
    when 'return_damaged' then
      qty_delta := new.quantity;
      damaged_delta := new.quantity;
    when 'inbound', 'transfer_in', 'return', 'adjustment' then qty_delta := new.quantity;
    else qty_delta := -new.quantity; -- outbound, transfer_out
  end case;

  insert into inventory.stock_levels (business_id, item_id, warehouse_id, quantity, reserved, damaged, expired, in_transit)
  values (new.business_id, new.item_id, new.warehouse_id, qty_delta, reserved_delta, damaged_delta, expired_delta, in_transit_delta)
  on conflict (item_id, warehouse_id)
  do update set
    quantity = inventory.stock_levels.quantity + qty_delta,
    reserved = inventory.stock_levels.reserved + reserved_delta,
    damaged = inventory.stock_levels.damaged + damaged_delta,
    expired = inventory.stock_levels.expired + expired_delta,
    in_transit = inventory.stock_levels.in_transit + in_transit_delta,
    updated_at = now()
  returning quantity - reserved - damaged - expired into _available;

  -- The upsert holds the row's lock, so this sees every other order's reservation.
  if new.type in ('reserve', 'xfer_ship') and new.quantity > 0 and _available < 0 then
    raise exception 'Not enough available stock: need %, have %', new.quantity, _available + new.quantity;
  end if;
  return new;
end;
$$;

create or replace function inventory.check_stock_alerts()
returns trigger
language plpgsql
security definer
set search_path = inventory, core
as $$
declare
  _reorder_point numeric;
  _item_name text;
  _sku text;
  _level_id uuid;
  _qty numeric;
  _severity inventory.alert_severity;
  _title text;
  _description text;
  _recommended text;
begin
  select a.reorder_point, i.name, i.sku into _reorder_point, _item_name, _sku
  from core.item_inventory_attrs a
  join core.items i on i.id = a.item_id
  where a.item_id = new.item_id;

  if _reorder_point is null or _reorder_point <= 0 then
    return new;
  end if;

  select id, quantity - damaged - expired into _level_id, _qty
  from inventory.stock_levels
  where item_id = new.item_id and warehouse_id = new.warehouse_id;

  if _level_id is null then
    return new;
  end if;

  if _qty > _reorder_point then
    update inventory.alerts
    set status = 'resolved', resolved_at = now(), resolution = 'Stock replenished above reorder point'
    where business_id = new.business_id and entity_type = 'stock_level' and entity_id = _level_id
      and status in ('open', 'acknowledged');
    return new;
  end if;

  if _qty <= 0 then
    _severity := 'critical';
    _title := _item_name || ' is out of stock';
  else
    _severity := 'warning';
    _title := _item_name || ' is below its reorder point';
  end if;
  _description := format('%s usable units on hand (SKU %s). Reorder point is %s.', _qty, _sku, _reorder_point);
  _recommended := format('Create a purchase order for at least %s units.', greatest(_reorder_point - _qty, 0));

  update inventory.alerts
  set severity = _severity, title = _title, description = _description,
      recommended_action = _recommended, updated_at = now()
  where business_id = new.business_id and entity_type = 'stock_level' and entity_id = _level_id
    and status in ('open', 'acknowledged');

  if not found then
    insert into inventory.alerts (business_id, type, severity, title, description, entity_type, entity_id, recommended_action)
    values (new.business_id, 'low_stock', _severity, _title, _description, 'stock_level', _level_id, _recommended);
  end if;

  return new;
end;
$$;

create or replace function inventory.confirm_sales_order(_document_id uuid)
returns void
language plpgsql
set search_path = inventory, core
as $$
declare
  _doc core.documents%rowtype;
  _warehouse_id uuid;
  _item record;
  _available numeric;
  _short text := '';
begin
  -- One at a time per order: a double-click or a second person waits here, then sees the
  -- new status below, so stock never moves twice.
  perform pg_advisory_xact_lock(hashtextextended(_document_id::text, 0));

  select * into _doc from core.documents where id = _document_id and doc_type = 'sales_order';
  if not found then
    raise exception 'Sales order not found';
  end if;
  if _doc.status <> 'draft' then
    raise exception 'Only a draft order can be confirmed';
  end if;
  _warehouse_id := (_doc.source_ref->>'warehouse_id')::uuid;

  for _item in
    select dl.item_id, sum(dl.quantity) as quantity, i.name, i.sku
    from core.document_lines dl
    join core.items i on i.id = dl.item_id
    where dl.document_id = _document_id
    group by dl.item_id, i.name, i.sku
  loop
    select coalesce(sl.quantity, 0) - coalesce(sl.reserved, 0) - coalesce(sl.damaged, 0) - coalesce(sl.expired, 0)
    into _available
    from inventory.stock_levels sl
    where sl.item_id = _item.item_id and sl.warehouse_id = _warehouse_id;

    if coalesce(_available, 0) < _item.quantity then
      -- coalesce _item.sku -- it's nullable (D-4: service/labour items, or any item just
      -- never given one), and `||` concatenation with a NULL operand yields NULL for the
      -- whole expression, which silently poisons _short to NULL for the rest of the loop
      -- and beyond -- `_short <> ''` then evaluates to NULL (falsy), so the "not enough
      -- stock" exception below never fires at all. Caught by test-inventory-procedural.mjs.
      _short := _short || case when _short = '' then '' else '; ' end
        || _item.name || ' (' || coalesce(_item.sku, 'no SKU') || '): need ' || _item.quantity
        || ', have ' || coalesce(_available, 0) || ' available';
    end if;
  end loop;

  if _short <> '' then
    raise exception 'Not enough available stock — %', _short;
  end if;

  insert into inventory.stock_movements (business_id, item_id, warehouse_id, type, quantity, reference, notes, created_by)
  select _doc.business_id, dl.item_id, _warehouse_id, 'reserve', dl.quantity, _doc.number,
         'Reserved on sales order confirmation', auth.uid()
  from core.document_lines dl where dl.document_id = _document_id;

  update core.documents set status = 'confirmed' where id = _document_id;
end;
$$;

create or replace function inventory.ship_sales_order(_document_id uuid)
returns void
language plpgsql
set search_path = inventory, core
as $$
declare
  _doc core.documents%rowtype;
  _warehouse_id uuid;
begin
  -- One at a time per order: a double-click or a second person waits here, then sees the
  -- new status below, so stock never moves twice.
  perform pg_advisory_xact_lock(hashtextextended(_document_id::text, 0));

  select * into _doc from core.documents where id = _document_id and doc_type = 'sales_order';
  if not found then
    raise exception 'Sales order not found';
  end if;
  if _doc.status not in ('confirmed', 'processing', 'packed') then
    raise exception 'Order must be confirmed before it can be shipped';
  end if;
  _warehouse_id := (_doc.source_ref->>'warehouse_id')::uuid;

  insert into inventory.stock_movements (business_id, item_id, warehouse_id, type, quantity, reference, notes, created_by)
  select _doc.business_id, dl.item_id, _warehouse_id, 'outbound', dl.quantity, _doc.number,
         'Shipped against sales order', auth.uid()
  from core.document_lines dl where dl.document_id = _document_id;

  insert into inventory.stock_movements (business_id, item_id, warehouse_id, type, quantity, reference, notes, created_by)
  select _doc.business_id, dl.item_id, _warehouse_id, 'unreserve', dl.quantity, _doc.number,
         'Reservation released on shipment', auth.uid()
  from core.document_lines dl where dl.document_id = _document_id;

  update core.documents set status = 'shipped' where id = _document_id;
end;
$$;

create or replace function inventory.cancel_sales_order(_document_id uuid)
returns void
language plpgsql
set search_path = inventory, core
as $$
declare
  _doc core.documents%rowtype;
  _warehouse_id uuid;
begin
  -- One at a time per order: a double-click or a second person waits here, then sees the
  -- new status below, so stock never moves twice.
  perform pg_advisory_xact_lock(hashtextextended(_document_id::text, 0));

  select * into _doc from core.documents where id = _document_id and doc_type = 'sales_order';
  if not found then
    raise exception 'Sales order not found';
  end if;
  if _doc.status in ('shipped', 'delivered', 'cancelled', 'returned') then
    raise exception 'An order that has already shipped cannot be cancelled';
  end if;
  _warehouse_id := (_doc.source_ref->>'warehouse_id')::uuid;

  if _doc.status <> 'draft' then
    insert into inventory.stock_movements (business_id, item_id, warehouse_id, type, quantity, reference, notes, created_by)
    select _doc.business_id, dl.item_id, _warehouse_id, 'unreserve', dl.quantity, _doc.number,
           'Reservation released on cancellation', auth.uid()
    from core.document_lines dl where dl.document_id = _document_id;
  end if;

  update core.documents set status = 'cancelled' where id = _document_id;
end;
$$;

create or replace function inventory.ship_stock_transfer(_transfer_id uuid)
returns void
language plpgsql
set search_path = inventory, core
as $$
declare
  _transfer inventory.stock_transfers%rowtype;
  _short record;
begin
  -- One at a time per transfer: a double-click or a second person waits here, then sees the
  -- new status below, so stock never moves twice.
  perform pg_advisory_xact_lock(hashtextextended(_transfer_id::text, 0));

  select * into _transfer from inventory.stock_transfers where id = _transfer_id;
  if not found then
    raise exception 'Stock transfer not found';
  end if;
  if _transfer.status <> 'approved' then
    raise exception 'Stock transfer must be approved before it can be shipped';
  end if;

  select i.item_id, it.sku, i.quantity, coalesce(l.quantity - l.reserved - l.damaged - l.expired, 0) as available
  into _short
  from (
    select ti.item_id, sum(ti.quantity) as quantity
    from inventory.stock_transfer_items ti
    where ti.stock_transfer_id = _transfer_id
    group by ti.item_id
  ) i
  join core.items it on it.id = i.item_id
  left join inventory.stock_levels l on l.item_id = i.item_id and l.warehouse_id = _transfer.source_warehouse_id
  where i.quantity > coalesce(l.quantity - l.reserved - l.damaged - l.expired, 0)
  limit 1;
  if found then
    raise exception 'Not enough available stock for %: need %, have %', _short.sku, _short.quantity, _short.available;
  end if;

  insert into inventory.stock_movements (business_id, item_id, warehouse_id, type, quantity, reference, notes, created_by)
  select _transfer.business_id, i.item_id, _transfer.source_warehouse_id, 'xfer_ship', i.quantity,
    _transfer.transfer_number, 'Shipped on stock transfer', auth.uid()
  from inventory.stock_transfer_items i where i.stock_transfer_id = _transfer_id;

  insert into inventory.stock_movements (business_id, item_id, warehouse_id, type, quantity, reference, notes, created_by)
  select _transfer.business_id, i.item_id, _transfer.destination_warehouse_id, 'xfer_arrive', i.quantity,
    _transfer.transfer_number, 'In transit on stock transfer', auth.uid()
  from inventory.stock_transfer_items i where i.stock_transfer_id = _transfer_id;

  update inventory.stock_transfers set status = 'in_transit', shipped_at = now() where id = _transfer_id;
end;
$$;

create or replace function inventory.approve_sales_return(_document_id uuid)
returns void
language plpgsql
set search_path = inventory, core
as $$
declare
  _return core.documents%rowtype;
  _so core.documents%rowtype;
  _warehouse_id uuid;
  _invoice_id uuid;
  _line record;
  _so_qty numeric;
  _already_returned numeric;
  _this_return numeric;
  _return_total numeric := 0;
  _invoice core.documents%rowtype;
  _credited_subtotal numeric;
  _invoice_remaining numeric;
  _is_full boolean;
  _cn_id uuid;
begin
  -- One at a time per return: a double-click or a second person waits here, then sees the
  -- new status below, so stock never moves twice.
  perform pg_advisory_xact_lock(hashtextextended(_document_id::text, 0));

  select * into _return from core.documents where id = _document_id and doc_type = 'sales_return';
  if not found then
    raise exception 'Sales return not found';
  end if;
  if _return.status <> 'draft' then
    raise exception 'Only a draft return can be approved';
  end if;

  _invoice_id := (_return.source_ref->>'sales_invoice_id')::uuid;
  if _invoice_id is null then
    raise exception 'Generate the sales invoice for this order before approving a return against it';
  end if;

  if not exists (select 1 from core.document_lines where document_id = _document_id) then
    raise exception 'Add at least one line item before approving this return';
  end if;

  select * into _so from core.documents where id = (_return.source_ref->>'sales_order_id')::uuid;
  -- Two returns of one order are approved one after the other, so the cap below counts both.
  perform pg_advisory_xact_lock(hashtextextended(_so.id::text, 0));
  _warehouse_id := (_so.source_ref->>'warehouse_id')::uuid;

  for _line in
    select dl.id, dl.item_id, dl.quantity, dl.unit_price,
           coalesce(srls.restock, true) as restock, coalesce(srls.is_damaged, false) as is_damaged,
           i.name, i.sku
    from core.document_lines dl
    join core.items i on i.id = dl.item_id
    left join inventory.sales_return_lines_stock srls on srls.document_line_id = dl.id
    where dl.document_id = _document_id
  loop
    select coalesce(sum(dl2.quantity), 0) into _so_qty
    from core.document_lines dl2
    where dl2.document_id = _so.id and dl2.item_id = _line.item_id;

    select coalesce(sum(dl2.quantity), 0) into _already_returned
    from core.document_lines dl2
    join core.documents r2 on r2.id = dl2.document_id
    where r2.doc_type = 'sales_return' and r2.source_ref->>'sales_order_id' = _so.id::text
      and r2.status in ('approved', 'completed') and r2.id <> _document_id
      and dl2.item_id = _line.item_id;

    select coalesce(sum(dl2.quantity), 0) into _this_return
    from core.document_lines dl2
    where dl2.document_id = _document_id and dl2.item_id = _line.item_id;

    if _already_returned + _this_return > _so_qty then
      raise exception 'Cannot return more than was sold for % (%): sold %, already returned %',
        _line.name, coalesce(_line.sku, 'no SKU'), _so_qty, _already_returned;
    end if;

    if _line.restock then
      insert into inventory.stock_movements (business_id, item_id, warehouse_id, type, quantity, reference, notes, created_by)
      values (
        _return.business_id, _line.item_id, _warehouse_id,
        (case when _line.is_damaged then 'return_damaged' else 'return' end)::inventory.movement_type,
        _line.quantity, _return.number,
        case when _line.is_damaged then 'Returned damaged against sales return' else 'Restocked against sales return' end,
        auth.uid()
      );
    end if;

    _return_total := _return_total + _line.quantity * _line.unit_price;
  end loop;

  select * into _invoice from core.documents where id = _invoice_id and doc_type = 'invoice';
  select coalesce(sum(subtotal), 0) into _credited_subtotal
  from core.documents where doc_type = 'credit_note' and source_ref->>'sales_invoice_id' = _invoice_id::text;
  _invoice_remaining := _invoice.subtotal - _credited_subtotal;

  _is_full := _return_total >= _invoice_remaining;

  _cn_id := inventory.create_credit_note(
    _invoice_id, _is_full, case when _is_full then null else _return_total end,
    'Sales return ' || _return.number, _document_id
  );

  update core.documents
  set status = 'approved',
      source_ref = source_ref || jsonb_build_object('approved_by', auth.uid(), 'approved_at', now(), 'credit_note_id', _cn_id)
  where id = _document_id;
end;
$$;
