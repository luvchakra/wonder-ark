-- ARK-84: the same list of our own and test accounts, made quick for the portal to use.
--
-- The portal's row rules look the list up for every table and link. Postgres copied the whole query
-- into each of those places, up to 257 times in one query, and spent seconds planning it. Behind a
-- function it is planned once per connection. Same rows, same rule, no stored data is touched.
--
-- The portal's login could read only the ids, not why each is on the list. That stays so: the one
-- function it may run takes no input and returns ids alone.

-- The list itself, unchanged, for the owner only.
create view wonderapps_dashboard.left_out_list with (security_barrier = true) as
with people as (
  select u.id
  from auth.users u
  where exists (select 1 from platform.admins a where a.user_id = u.id and a.revoked_at is null)
    or exists (select 1 from wonderapps_dashboard.excluded_accounts e where e.account_id = u.id::text)
    or exists (select 1 from wonderapps_dashboard.own_addresses o where lower(u.email) like o.pattern)
    or coalesce(u.email, '') ~* '@([^@]+\.)?(example\.(com|org|net)|example|test|invalid|localhost)$'
),
demo as (
  select business_id as id from core.demo_seed_batches
  union
  select business_id from platform.business_environments where environment = 'sandbox'
),
-- A business counts while one real person is in it.
ours as (
  select b.id
  from core.businesses b
  where not exists (
    select 1
    from core.business_members m
    join auth.users u on u.id = m.user_id
    where m.business_id = b.id
      and m.status in ('active', 'suspended')
      and u.deleted_at is null
      and not exists (select 1 from people p where p.id = m.user_id)
  )
)
select id::text as id, 'person'::text as kind from people
union all
-- CRM notes name their author by employee id, not by sign-in id.
select e.id::text, 'employee' from core.employees e join people p on p.id = e.user_id
union all
select id::text, 'demo business' from demo
union all
select o.id::text, 'business' from ours o where not exists (select 1 from demo d where d.id = o.id)
union all
-- Discovery's AI keys belong to the account, not to a business.
select a.id::text, 'account'
from core.accounts a
where not exists (
  select 1 from core.businesses b
  where b.account_id = a.id
    and not exists (select 1 from demo d where d.id = b.id)
    and not exists (select 1 from ours o where o.id = b.id)
);

revoke all on wonderapps_dashboard.left_out_list from public, anon, authenticated, service_role, wonderapps_dashboard;

create function wonderapps_dashboard.left_out_ids()
returns setof text
language plpgsql stable security definer set search_path = pg_catalog rows 100
as $$
begin
  return query select l.id from wonderapps_dashboard.left_out_list l;
end $$;

revoke all on function wonderapps_dashboard.left_out_ids() from public, anon, authenticated, service_role;
grant execute on function wonderapps_dashboard.left_out_ids() to wonderapps_dashboard;

-- Runs with the caller's own rights, and the portal's login may not run it.
create function wonderapps_dashboard.left_out_kind(left_out_id text)
returns text
language plpgsql stable set search_path = pg_catalog
as $$
begin
  return (select l.kind from wonderapps_dashboard.left_out_list l where l.id = left_out_id limit 1);
end $$;

revoke all on function wonderapps_dashboard.left_out_kind(text)
  from public, anon, authenticated, service_role, wonderapps_dashboard;

create or replace view wonderapps_dashboard.left_out with (security_barrier = true) as
select r.id, wonderapps_dashboard.left_out_kind(r.id) as kind
from wonderapps_dashboard.left_out_ids() as r(id);

-- The daily totals need the reason, so they read the list itself. Otherwise unchanged.
create or replace view wonderapps_dashboard.new_members_by_source with (security_barrier = true) as
select
  (u.email_confirmed_at at time zone 'Asia/Kolkata')::date as day,
  coalesce(s.source, 'unknown') as source,
  coalesce(s.medium, '') as medium,
  coalesce(s.campaign, '') as campaign,
  coalesce(s.landing, '') as landing,
  count(*)::integer as members
from auth.users u
left join platform.member_sources s on s.user_id = u.id
where u.email_confirmed_at is not null
  and u.deleted_at is null
  and not exists (select 1 from wonderapps_dashboard.left_out_list o where o.kind = 'person' and o.id = u.id::text)
  -- People only in demo or sandbox businesses. Someone in no business yet still counts.
  and (
    not exists (select 1 from core.business_members m where m.user_id = u.id)
    or exists (
      select 1 from core.business_members m
      where m.user_id = u.id
        and not exists (select 1 from wonderapps_dashboard.left_out_list o where o.kind = 'demo business' and o.id = m.business_id::text)
    )
  )
group by 1, 2, 3, 4, 5;
