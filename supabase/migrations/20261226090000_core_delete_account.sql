-- ARK-43: a person can delete their own account from Profile.
--
-- One transaction: either the account is gone and every business it touched is settled, or
-- nothing changed. What happens to each business the person belongs to:
--   leave   someone else owns it too, or the person isn't an owner: only their access ends;
--   close   they are the only person in it: the business is switched off and its records are
--           kept (ADR-9: records are never deleted by leaving; tax records must outlive the
--           person who kept them). The platform can switch it back on;
--   blocked they are the only owner and other people work in it: they must make someone else an
--           owner first, so nobody loses their workplace without warning.
--
-- Only the server calls these, after checking the password: a signed-in session alone is not
-- enough to delete an account.

create function core.account_deletion_plan(p_user uuid)
returns table (business_id uuid, name text, outcome text)
language sql
stable
security definer
set search_path = ''
as $$
  select b.id, b.name,
    case
      when m.role <> 'owner' or m.status <> 'active' or exists (
        select 1 from core.business_members o
        where o.business_id = b.id and o.user_id <> p_user and o.role = 'owner' and o.status = 'active'
      ) then 'leave'
      when b.status = 'active' and exists (
        select 1 from core.business_members o
        where o.business_id = b.id and o.user_id <> p_user and o.status = 'active'
      ) then 'blocked'
      else 'close'
    end
  from core.business_members m
  join core.businesses b on b.id = m.business_id
  where m.user_id = p_user and b.status <> 'decommissioned'
  order by b.name
$$;

revoke execute on function core.account_deletion_plan(uuid) from public, anon, authenticated;
grant execute on function core.account_deletion_plan(uuid) to service_role;

-- A business keeps an owner for as long as that owner exists. The one exception: the account
-- itself is being deleted (its auth.users row is already gone when this cascade runs) and the
-- business is already switched off. Deleting the owner of a working business is still refused,
-- whoever does it.
create or replace function core.guard_last_owner()
returns trigger
language plpgsql
security definer
set search_path = 'core'
as $$
begin
  if old.role = 'owner' and old.status = 'active'
     and (tg_op = 'DELETE' or new.role <> 'owner' or new.status <> 'active')
     and exists (select 1 from core.businesses where id = old.business_id)
     and not exists (
       select 1 from core.business_members
       where business_id = old.business_id and id <> old.id and role = 'owner' and status = 'active'
     )
     and not (
       tg_op = 'DELETE'
       and not exists (select 1 from auth.users where id = old.user_id)
       and exists (select 1 from core.businesses where id = old.business_id and status <> 'active')
     ) then
    raise exception 'A business must keep at least one owner. Transfer ownership first.' using errcode = '42501';
  end if;
  return coalesce(new, old);
end;
$$;

-- An order for an environment outlives the person who placed it, like every other record.
alter table platform.environment_orders alter column created_by drop not null;
alter table platform.environment_orders drop constraint environment_orders_created_by_fkey;
alter table platform.environment_orders
  add constraint environment_orders_created_by_fkey foreign key (created_by) references auth.users (id) on delete set null;

create function core.delete_account(p_user uuid)
returns table (business_id uuid, name text, outcome text)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_plan record;
  v_account uuid;
  v_heir uuid;
begin
  perform 1 from auth.users u where u.id = p_user for update;
  if not found then
    raise exception 'Account not found.' using errcode = 'P0002';
  end if;
  if exists (select 1 from platform.admins a where a.user_id = p_user and a.revoked_at is null) then
    raise exception 'A platform admin''s account can''t be deleted here. Remove their admin access first.' using errcode = '42501';
  end if;

  -- Nobody joins, leaves or changes role in these businesses until this is done.
  perform 1 from core.businesses b
    where b.id in (select m.business_id from core.business_members m where m.user_id = p_user)
    order by b.id for update;
  perform 1 from core.business_members m
    where m.business_id in (select x.business_id from core.business_members x where x.user_id = p_user)
    order by m.id for update;

  if exists (select 1 from core.account_deletion_plan(p_user) p where p.outcome = 'blocked') then
    raise exception 'Make someone else an owner first.' using errcode = '22023';
  end if;

  for v_plan in select * from core.account_deletion_plan(p_user) loop
    if v_plan.outcome = 'close' then
      update core.businesses b
         set status = 'suspended', disabled_by_owner = true, suspension_reason = 'The owner deleted their account'
       where b.status = 'active'
         and (b.id = v_plan.business_id
           or b.id in (select e.business_id from platform.business_environments e where e.parent_business_id = v_plan.business_id));
    end if;
    perform core.append_audit_log(v_plan.business_id, p_user, 'member.account_deleted', 'business', v_plan.business_id,
      null, jsonb_build_object('business', case v_plan.outcome when 'close' then 'closed' else 'kept' end));
    business_id := v_plan.business_id;
    name := v_plan.name;
    outcome := v_plan.outcome;
    return next;
  end loop;

  -- The billing account behind the businesses. Empty: it goes. Otherwise it loses the person's
  -- name, and another owner takes it over, but only when it holds nothing they couldn't
  -- already open.
  for v_account in
    select m.account_id from core.account_members m
    where m.user_id = p_user
      and not exists (select 1 from core.account_members o where o.account_id = m.account_id and o.user_id <> p_user)
  loop
    if not exists (select 1 from core.businesses b where b.account_id = v_account) then
      delete from core.accounts a where a.id = v_account;
      continue;
    end if;
    update core.accounts a set name = 'Account' where a.id = v_account;
    select o.user_id into v_heir
      from core.business_members o
      join core.businesses b on b.id = o.business_id
     where b.account_id = v_account and o.user_id <> p_user and o.role = 'owner' and o.status = 'active'
       and not exists (
         select 1 from core.businesses other
         where other.account_id = v_account
           and not exists (
             select 1 from core.business_members x
             where x.business_id = other.id and x.user_id = o.user_id and x.role = 'owner' and x.status = 'active'
           )
       )
     order by o.joined_at nulls last, o.user_id
     limit 1;
    if v_heir is not null then
      insert into core.account_members (account_id, user_id, role) values (v_account, v_heir, 'owner');
    end if;
  end loop;

  -- Sign-in methods, sessions, profile and memberships go with it.
  delete from auth.users u where u.id = p_user;
end;
$$;

revoke execute on function core.delete_account(uuid) from public, anon, authenticated;
grant execute on function core.delete_account(uuid) to service_role;
