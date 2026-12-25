-- ARK-31: two people receiving the same purchase order or transfer line at the same moment
-- (extends SP-3b, SP-7d and CRM-10.4).
--
-- Each checked the line before the other's receipt was saved, so both passed and more was
-- received than was ordered or shipped. Receiving now takes turns per order and per transfer,
-- and reads the line again when its turn comes. Cancelling a transfer takes the same turn, so
-- it can't put back units that are being received.
--
-- Functions only: no stored figure is changed. Existing grants carry over.

create or replace function inventory.receive_purchase_order_item(_document_line_id uuid, _quantity numeric)
returns void
language plpgsql
set search_path = inventory, core
as $$
declare
  _line core.document_lines%rowtype;
  _doc core.documents%rowtype;
  _warehouse_id uuid;
  _total_ordered numeric;
  _total_received numeric;
begin
  select * into _line from core.document_lines where id = _document_line_id;
  if not found then
    raise exception 'Purchase order line not found';
  end if;
  -- One receipt at a time per order. The line is read again once the lock is held, so the
  -- check below counts what the other person has just received.
  perform pg_advisory_xact_lock(hashtextextended(_line.document_id::text, 0));
  select * into _line from core.document_lines where id = _document_line_id;
  if not found then
    raise exception 'Purchase order line not found';
  end if;
  if _quantity is null or _quantity <= 0 then
    raise exception 'Quantity must be positive';
  end if;
  if _line.received_quantity + _quantity > _line.quantity then
    raise exception 'Cannot receive more than the ordered quantity';
  end if;

  select * into _doc from core.documents where id = _line.document_id and doc_type = 'purchase_order';
  if not found then
    raise exception 'Purchase order not found';
  end if;
  if _doc.status not in ('sent', 'approved', 'partially_received') then
    raise exception 'Purchase order must be approved and sent before it can be received';
  end if;
  _warehouse_id := (_doc.source_ref->>'warehouse_id')::uuid;

  insert into inventory.stock_movements (business_id, item_id, warehouse_id, type, quantity, reference, notes, created_by)
  values (_doc.business_id, _line.item_id, _warehouse_id, 'inbound', _quantity, _doc.number, 'Received against purchase order', auth.uid());

  update core.document_lines set received_quantity = received_quantity + _quantity where id = _document_line_id;

  select sum(quantity), sum(received_quantity) into _total_ordered, _total_received
  from core.document_lines where document_id = _doc.id;

  update core.documents
  set status = case when _total_received >= _total_ordered then 'received' else 'partially_received' end
  where id = _doc.id;

  -- required_module = 'crm': this event's only registered consumer today is CRM-10.4's
  -- own handler (events/handlers.ts) -- a business with inventory licensed but not crm
  -- parks this event (core/events/drain.ts) rather than the handler running against a
  -- schema the business isn't entitled to, same as publish()'s own documented use of
  -- this column, replayed automatically once crm is activated (C-4).
  insert into core.domain_events (business_id, type, payload, required_module)
  values (
    _doc.business_id,
    'inventory.stock.replenished',
    jsonb_build_object('itemId', _line.item_id, 'warehouseId', _warehouse_id, 'quantity', _quantity, 'documentId', _doc.id),
    'crm'
  );
end;
$$;

create or replace function inventory.receive_stock_transfer_item(_item_id uuid, _quantity numeric, _damaged_quantity numeric default 0)
returns void
language plpgsql
set search_path = inventory
as $$
declare
  _item inventory.stock_transfer_items%rowtype;
  _transfer inventory.stock_transfers%rowtype;
  _total_qty numeric;
  _total_accounted numeric;
begin
  select * into _item from inventory.stock_transfer_items where id = _item_id;
  if not found then
    raise exception 'Stock transfer item not found';
  end if;
  -- Same lock as shipping and cancelling the transfer, then a fresh read of the line.
  perform pg_advisory_xact_lock(hashtextextended(_item.stock_transfer_id::text, 0));
  select * into _item from inventory.stock_transfer_items where id = _item_id;
  if not found then
    raise exception 'Stock transfer item not found';
  end if;
  if coalesce(_quantity, 0) <= 0 and coalesce(_damaged_quantity, 0) <= 0 then
    raise exception 'Received and/or damaged quantity must be positive';
  end if;
  if _item.received_quantity + _item.damaged_quantity + coalesce(_quantity, 0) + coalesce(_damaged_quantity, 0) > _item.quantity then
    raise exception 'Cannot receive more than the shipped quantity';
  end if;

  select * into _transfer from inventory.stock_transfers where id = _item.stock_transfer_id;
  if _transfer.status <> 'in_transit' then
    raise exception 'Stock transfer must be in transit before it can be received';
  end if;

  if coalesce(_quantity, 0) > 0 then
    insert into inventory.stock_movements (business_id, item_id, warehouse_id, type, quantity, reference, notes, created_by)
    values (_transfer.business_id, _item.item_id, _transfer.destination_warehouse_id, 'xfer_receive', _quantity,
      _transfer.transfer_number, 'Received against stock transfer', auth.uid());
  end if;
  if coalesce(_damaged_quantity, 0) > 0 then
    insert into inventory.stock_movements (business_id, item_id, warehouse_id, type, quantity, reference, notes, created_by)
    values (_transfer.business_id, _item.item_id, _transfer.destination_warehouse_id, 'xfer_receive_damaged', _damaged_quantity,
      _transfer.transfer_number, 'Received damaged against stock transfer', auth.uid());
  end if;

  update inventory.stock_transfer_items
  set received_quantity = received_quantity + coalesce(_quantity, 0),
      damaged_quantity = damaged_quantity + coalesce(_damaged_quantity, 0)
  where id = _item_id;

  select sum(quantity), sum(received_quantity + damaged_quantity) into _total_qty, _total_accounted
  from inventory.stock_transfer_items where stock_transfer_id = _transfer.id;

  if _total_accounted >= _total_qty then
    update inventory.stock_transfers set status = 'received', received_at = now() where id = _transfer.id;
  end if;
end;
$$;

create or replace function inventory.cancel_stock_transfer(_transfer_id uuid)
returns void
language plpgsql
set search_path = inventory
as $$
declare
  _transfer inventory.stock_transfers%rowtype;
begin
  perform pg_advisory_xact_lock(hashtextextended(_transfer_id::text, 0));

  select * into _transfer from inventory.stock_transfers where id = _transfer_id;
  if not found then
    raise exception 'Stock transfer not found';
  end if;
  if _transfer.status in ('received', 'completed', 'cancelled') then
    raise exception 'This stock transfer can no longer be cancelled';
  end if;

  if _transfer.status = 'in_transit' then
    insert into inventory.stock_movements (business_id, item_id, warehouse_id, type, quantity, reference, notes, created_by)
    select _transfer.business_id, i.item_id, _transfer.source_warehouse_id, 'xfer_cancel_ship',
      i.quantity - i.received_quantity - i.damaged_quantity, _transfer.transfer_number,
      'Stock transfer cancelled in transit', auth.uid()
    from inventory.stock_transfer_items i
    where i.stock_transfer_id = _transfer_id and i.quantity - i.received_quantity - i.damaged_quantity > 0;

    insert into inventory.stock_movements (business_id, item_id, warehouse_id, type, quantity, reference, notes, created_by)
    select _transfer.business_id, i.item_id, _transfer.destination_warehouse_id, 'xfer_cancel_arrive',
      i.quantity - i.received_quantity - i.damaged_quantity, _transfer.transfer_number,
      'Stock transfer cancelled in transit', auth.uid()
    from inventory.stock_transfer_items i
    where i.stock_transfer_id = _transfer_id and i.quantity - i.received_quantity - i.damaged_quantity > 0;
  end if;

  update inventory.stock_transfers set status = 'cancelled', cancelled_at = now() where id = _transfer_id;
end;
$$;
