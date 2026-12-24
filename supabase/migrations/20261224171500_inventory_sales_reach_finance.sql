-- ARK-24 / ARK-32 / ARK-23: Inventory's sales reach Finance, with what the goods cost, and a
-- credit note reverses what was really charged.
--
-- Both functions left their document at the table's default status, 'draft'. Finance skips
-- drafts (a draft isn't a sale yet), and credit notes were never announced to it at all, so no
-- Inventory sale or credit note reached the books. A generated invoice and a recorded credit
-- note are final the moment they exist, so they are now 'issued'.
--
-- ARK-23: a credit note was worked out from the invoice's value before its discount and without
-- its shipping, so crediting a 400 invoice in full gave back 500. Its taxable value is now what
-- GST was charged on: subtotal - discount + shipping.
--
-- Replaces functions only: no table, policy or existing row changes.

create or replace function inventory.generate_sales_invoice(_document_id uuid)
returns uuid
language plpgsql
set search_path = inventory, core
as $$
declare
  _so core.documents%rowtype;
  _invoice_id uuid;
  _invoice_number text;
  _item_costs jsonb;
  _cost_of_goods numeric;
begin
  select * into _so from core.documents where id = _document_id and doc_type = 'sales_order';
  if not found then
    raise exception 'Sales order not found';
  end if;
  if _so.status not in ('confirmed', 'processing', 'packed', 'shipped', 'delivered') then
    raise exception 'An invoice can only be generated from a confirmed or shipped sales order';
  end if;
  if exists (select 1 from core.documents where doc_type = 'invoice' and source_ref->>'sales_order_id' = _document_id::text) then
    raise exception 'An invoice already exists for this sales order';
  end if;

  -- ARK-32: what the goods cost, as recorded on each product today. Kept on the invoice so a
  -- later change to a cost price never changes what this sale cost.
  select coalesce(jsonb_object_agg(i.id, i.cost_price), '{}'::jsonb)
  into _item_costs
  from core.items i
  where i.kind in ('good', 'part')
    and i.id in (select dl.item_id from core.document_lines dl where dl.document_id = _document_id);

  select coalesce(round(sum(dl.quantity * (_item_costs->>dl.item_id::text)::numeric), 2), 0)
  into _cost_of_goods
  from core.document_lines dl
  where dl.document_id = _document_id and _item_costs ? dl.item_id::text;

  _invoice_number := core.next_number(_so.business_id, 'invoice', 'INV');

  insert into core.documents (
    business_id, doc_type, source_module, source_ref, party_id, number, status,
    subtotal, discount_amount, cgst_amount, sgst_amount, igst_amount, shipping_amount
  ) values (
    _so.business_id, 'invoice', 'inventory', jsonb_build_object(
      'sales_order_id', _document_id, 'warehouse_id', _so.source_ref->>'warehouse_id',
      'cost_of_goods', _cost_of_goods, 'item_costs', _item_costs
    ),
    _so.party_id, _invoice_number, 'issued',
    _so.subtotal, _so.discount_amount, _so.cgst_amount, _so.sgst_amount, _so.igst_amount, _so.shipping_amount
  ) returning id into _invoice_id;

  insert into core.document_lines (
    business_id, document_id, item_id, quantity, unit_price, hsn_code, tax_rate,
    taxable, cgst_amount, sgst_amount, igst_amount, sort_order
  )
  select dl.business_id, _invoice_id, dl.item_id, dl.quantity, dl.unit_price, dl.hsn_code, dl.tax_rate,
         dl.taxable, dl.cgst_amount, dl.sgst_amount, dl.igst_amount, dl.sort_order
  from core.document_lines dl
  where dl.document_id = _document_id;

  return _invoice_id;
end;
$$;

create or replace function inventory.create_credit_note(
  _invoice_id uuid,
  _is_full boolean,
  _subtotal numeric default null,
  _reason text default null,
  _sales_return_id uuid default null
)
returns uuid
language plpgsql
set search_path = inventory, core
as $$
declare
  _invoice core.documents%rowtype;
  _invoice_value numeric;
  _returned_value numeric;
  _credited_subtotal numeric;
  _credited_cgst numeric;
  _credited_sgst numeric;
  _credited_igst numeric;
  _remaining_subtotal numeric;
  _ratio numeric;
  _cn_subtotal numeric;
  _cn_cgst numeric := 0;
  _cn_sgst numeric := 0;
  _cn_igst numeric := 0;
  _cn_id uuid;
  _cn_number text;
  _cost_of_goods numeric;
begin
  select * into _invoice from core.documents where id = _invoice_id and doc_type = 'invoice';
  if not found then
    raise exception 'Invoice not found';
  end if;

  select coalesce(sum(subtotal - discount_amount + shipping_amount), 0), coalesce(sum(cgst_amount), 0),
         coalesce(sum(sgst_amount), 0), coalesce(sum(igst_amount), 0)
  into _credited_subtotal, _credited_cgst, _credited_sgst, _credited_igst
  from core.documents where doc_type = 'credit_note' and source_ref->>'sales_invoice_id' = _invoice_id::text;

  _invoice_value := _invoice.subtotal - _invoice.discount_amount + _invoice.shipping_amount;
  _remaining_subtotal := _invoice_value - _credited_subtotal;
  if _remaining_subtotal <= 0 then
    raise exception 'This invoice has already been fully credited';
  end if;

  -- A return is credited at what the customer paid for those goods: their price less the
  -- invoice's discount. Shipping comes back only when the whole order does.
  if _sales_return_id is not null then
    select coalesce(sum(quantity * unit_price), 0) into _returned_value
    from core.document_lines where document_id = _sales_return_id;
    _subtotal := case when _invoice.subtotal > 0
      then round(_returned_value * (_invoice.subtotal - _invoice.discount_amount) / _invoice.subtotal, 2) else 0 end;
    _is_full := _returned_value >= _invoice.subtotal or _subtotal >= _remaining_subtotal;
  end if;

  if _is_full then
    _cn_subtotal := _remaining_subtotal;
    _cn_cgst := _invoice.cgst_amount - _credited_cgst;
    _cn_sgst := _invoice.sgst_amount - _credited_sgst;
    _cn_igst := _invoice.igst_amount - _credited_igst;
  else
    if _subtotal is null or _subtotal <= 0 then
      raise exception 'Enter a credit amount greater than zero';
    end if;
    if _subtotal > _remaining_subtotal then
      raise exception 'Cannot credit more than the remaining invoice value (%)', _remaining_subtotal;
    end if;

    _cn_subtotal := _subtotal;
    _ratio := case when _invoice_value > 0 then _subtotal / _invoice_value else 0 end;
    _cn_cgst := round(_invoice.cgst_amount * _ratio, 2);
    _cn_sgst := round(_invoice.sgst_amount * _ratio, 2);
    _cn_igst := round(_invoice.igst_amount * _ratio, 2);
  end if;

  -- ARK-32: goods put back on the shelf stop being a cost of sale, at the cost they were sold
  -- at. Damaged and credit-only lines don't: those goods can't be sold again.
  if _sales_return_id is not null then
    select round(sum(dl.quantity * coalesce((_invoice.source_ref->'item_costs'->>dl.item_id::text)::numeric, i.cost_price)), 2)
    into _cost_of_goods
    from core.document_lines dl
    join core.items i on i.id = dl.item_id and i.kind in ('good', 'part')
    left join inventory.sales_return_lines_stock srls on srls.document_line_id = dl.id
    where dl.document_id = _sales_return_id
      and coalesce(srls.restock, true) and not coalesce(srls.is_damaged, false);
  end if;

  _cn_number := inventory.next_credit_note_number(_invoice.business_id);

  insert into core.documents (
    business_id, doc_type, source_module, source_ref, party_id, number, status, doc_date, reason,
    subtotal, cgst_amount, sgst_amount, igst_amount, total_amount, created_by
  ) values (
    _invoice.business_id, 'credit_note', 'inventory',
    jsonb_build_object('sales_invoice_id', _invoice_id, 'is_full', _is_full, 'sales_return_id', _sales_return_id)
      || case when _cost_of_goods is null then '{}'::jsonb else jsonb_build_object('cost_of_goods', _cost_of_goods) end,
    _invoice.party_id, _cn_number, 'issued', current_date, _reason,
    _cn_subtotal, _cn_cgst, _cn_sgst, _cn_igst, _cn_subtotal + _cn_cgst + _cn_sgst + _cn_igst, auth.uid()
  ) returning id into _cn_id;

  -- ARK-24: queued with the credit note itself, so it can't be issued without Finance hearing
  -- of it, whether it was recorded by hand or came from an approved return.
  insert into core.domain_events (business_id, type, payload, required_module)
  values (
    _invoice.business_id, 'document.issued',
    jsonb_build_object('documentId', _cn_id, 'docType', 'credit_note'), 'gst'
  );

  return _cn_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- An approved return always issues a credit note, and that credit note is the reversal of the
-- sale. Counting the return as well took it off sales twice, now that credit notes are no
-- longer drafts. The by-item report still reads the return's lines, through its credit note
-- (which has none of its own), so returned goods come off the right product.
-- ---------------------------------------------------------------------------

create or replace function gst.sales_by_party(p_business_id uuid, p_from date, p_to date)
returns table (
  party_id uuid,
  party_name text,
  document_count bigint,
  taxable_value numeric,
  tax numeric,
  total numeric
)
language sql
stable
set search_path = gst
as $$
  with signed as (
    select
      d.party_id,
      case when d.doc_type = 'credit_note' then -1 else 1 end as sign,
      d.subtotal - d.discount_amount + d.shipping_amount as taxable,
      d.cgst_amount + d.sgst_amount + d.igst_amount as tax,
      d.total_amount as total
    from core.documents d
    where d.business_id = p_business_id
      and p_business_id in (select core.licensed_business_ids('gst'))
      and d.doc_type in ('invoice', 'debit_note', 'credit_note')
      and d.status not in ('draft', 'cancelled')
      and (p_from is null or d.doc_date >= p_from)
      and (p_to is null or d.doc_date <= p_to)
  )
  select
    s.party_id,
    p.name,
    count(*) filter (where s.sign = 1),
    sum(s.sign * s.taxable),
    sum(s.sign * s.tax),
    sum(s.sign * s.total)
  from signed s
  join core.parties p on p.id = s.party_id
  group by s.party_id, p.name
  order by sum(s.sign * s.taxable) desc, p.name;
$$;

create or replace function gst.sales_by_item(p_business_id uuid, p_from date, p_to date)
returns table (
  item_id uuid,
  item_name text,
  item_kind text,
  sku text,
  quantity numeric,
  sales_value numeric
)
language sql
stable
set search_path = gst
as $$
  with docs as (
    select case when d.doc_type = 'credit_note' then coalesce((d.source_ref->>'sales_return_id')::uuid, d.id) else d.id end as lines_of,
           case when d.doc_type = 'credit_note' then -1 else 1 end as sign,
           d.subtotal - d.discount_amount + d.shipping_amount as taxable
    from core.documents d
    where d.business_id = p_business_id
      and p_business_id in (select core.licensed_business_ids('gst'))
      and d.doc_type in ('invoice', 'debit_note', 'credit_note')
      and d.status not in ('draft', 'cancelled')
      and (p_from is null or d.doc_date >= p_from)
      and (p_to is null or d.doc_date <= p_to)
  )
  select i.id, i.name, i.kind, i.sku, sum(docs.sign * l.quantity), round(sum(docs.sign * l.quantity * l.unit_price), 2)
  from docs
  join core.document_lines l on l.document_id = docs.lines_of
  join core.items i on i.id = l.item_id
  group by i.id, i.name, i.kind, i.sku
  union all
  select null, null, null, null, null, sum(docs.sign * docs.taxable)
  from docs
  where not exists (select 1 from core.document_lines l where l.document_id = docs.lines_of)
  having count(*) > 0
  order by 6 desc nulls last;
$$;
