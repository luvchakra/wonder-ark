-- ARK-84: our own and test accounts never count in the WonderApps portal's numbers.
--
-- One list, wonderapps_dashboard.left_out, says who and which businesses are ours. The portal's
-- role gets it from a script run by hand on the live database (docs/ops/deployment-setup.md), which
-- hides those rows from that role in every table it reads. Nothing in the app reads any of this.

-- The owner's own addresses, as LIKE patterns in lower case. Typed into the live database only:
-- never write one in this repository.
create table wonderapps_dashboard.own_addresses (
  pattern text primary key check (pattern = lower(pattern) and pattern like '%_@_%')
);
alter table wonderapps_dashboard.own_addresses enable row level security;
revoke all on wonderapps_dashboard.own_addresses from public, anon, authenticated, service_role;

-- Runs as its owner on purpose, like new_members_by_source: whoever reads the ids can't read the
-- accounts, addresses or lists behind them. The rule is shared by the WonderApps apps.
create view wonderapps_dashboard.left_out with (security_barrier = true) as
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

revoke all on wonderapps_dashboard.left_out from public, anon, authenticated, service_role;

-- Same columns and the same numbers as before, now following the one list above.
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
  and not exists (select 1 from wonderapps_dashboard.left_out o where o.kind = 'person' and o.id = u.id::text)
  -- People only in demo or sandbox businesses. Someone in no business yet still counts.
  and (
    not exists (select 1 from core.business_members m where m.user_id = u.id)
    or exists (
      select 1 from core.business_members m
      where m.user_id = u.id
        and not exists (select 1 from wonderapps_dashboard.left_out o where o.kind = 'demo business' and o.id = m.business_id::text)
    )
  )
group by 1, 2, 3, 4, 5;
