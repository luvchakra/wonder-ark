-- EVENTS-01: an entry in a closed period can be marked as reversed.
--
-- A reversal is a new entry dated in an open period, and it exists for exactly the case
-- where the original's period is locked or filed. Marking the original `reversed` is an
-- update to a row in that closed period, so the period check refused it. This lets that one
-- change through: `posted` to `reversed` with nothing else about the entry different. The
-- figures are untouched (reports count posted and reversed entries alike). Every other
-- write to a closed period is still refused.
create or replace function gst.check_journal_entry_period_open()
returns trigger language plpgsql security definer set search_path = gst as $$
declare
  period_status text;
begin
  if tg_op = 'UPDATE' and old.status = 'posted' and new.status = 'reversed'
     and to_jsonb(new) - 'status' - 'updated_at' = to_jsonb(old) - 'status' - 'updated_at' then
    return new;
  end if;

  select status into period_status
    from gst.accounting_periods
    where business_id = new.business_id
      and new.posting_date between start_date and end_date
    limit 1;

  if period_status in ('locked', 'filed', 'closed') then
    raise exception 'accounting period covering % is % and cannot accept postings',
      new.posting_date, period_status;
  end if;
  return new;
end; $$;
