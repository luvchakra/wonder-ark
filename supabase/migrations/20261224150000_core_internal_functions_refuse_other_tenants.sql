-- SEC-2 (coverage gap G-15): four SECURITY DEFINER functions in `core` were executable by
-- any signed-in user and never checked whose record they were given, so one customer could
-- change another's by id. Found by scripts/test-function-tenant-attacks.mjs, which now
-- attacks every function a signed-in user can call.

-- Only the server's own service-role code calls these two (packages/core/src/events/drain.ts),
-- and only the document triggers, which run as their owner, call the third.
revoke execute on function core.record_domain_event_attempt(uuid, text, text) from public, anon, authenticated;
revoke execute on function core.replay_parked_events(uuid, text) from public, anon, authenticated;
revoke execute on function core.recompute_document_totals(uuid) from public, anon, authenticated;
grant execute on function core.record_domain_event_attempt(uuid, text, text) to service_role;
grant execute on function core.replay_parked_events(uuid, text) to service_role;
grant execute on function core.recompute_document_totals(uuid) to service_role;

-- This one is called in the user's own session (packages/core/src/billing/queries.ts), so it
-- checks for itself: the account must be the caller's, or own a business they belong to
-- (staff are members of the business, not of the account). The server has no auth.uid().
create or replace function core.consume_purchased_ai_credit(p_account_id uuid)
returns boolean
language plpgsql
security definer
set search_path = core
as $$
declare
  v_rows integer;
begin
  if auth.uid() is not null
     and p_account_id not in (select core.user_account_ids())
     and not exists (
       select 1 from core.businesses b
       where b.account_id = p_account_id and b.id in (select core.user_business_ids())
     ) then
    raise exception 'Not a member of this account.' using errcode = '42501';
  end if;

  update core.ai_credit_balances
  set remaining_runs = remaining_runs - 1, updated_at = now()
  where account_id = p_account_id and remaining_runs > 0;
  get diagnostics v_rows = row_count;
  return v_rows > 0;
end;
$$;

revoke execute on function core.consume_purchased_ai_credit(uuid) from public, anon;
grant execute on function core.consume_purchased_ai_credit(uuid) to authenticated, service_role;

-- discovery.start_investor_pipeline() runs with the caller's own rights, so its row was
-- always filed under the caller's business, but nothing stopped it naming another
-- customer's investor or round. A trigger covers the function and a direct insert alike.
-- The message is the same for a foreign id and one that doesn't exist.
create function discovery.enforce_investor_pipeline_business_id()
returns trigger
language plpgsql
security definer
set search_path = discovery
as $$
begin
  if not exists (select 1 from discovery.investors i where i.id = new.investor_id and i.business_id = new.business_id) then
    raise exception 'investor_id % does not belong to business_id %', new.investor_id, new.business_id;
  end if;
  if not exists (select 1 from discovery.funding_rounds r where r.id = new.round_id and r.business_id = new.business_id) then
    raise exception 'round_id % does not belong to business_id %', new.round_id, new.business_id;
  end if;
  if new.primary_contact_id is not null
     and not exists (select 1 from core.party_contacts c where c.id = new.primary_contact_id and c.business_id = new.business_id) then
    raise exception 'primary_contact_id % does not belong to business_id %', new.primary_contact_id, new.business_id;
  end if;
  return new;
end;
$$;

create trigger investor_pipeline_enforce_business_id
  before insert or update of business_id, investor_id, round_id, primary_contact_id on discovery.investor_pipeline
  for each row execute function discovery.enforce_investor_pipeline_business_id();
