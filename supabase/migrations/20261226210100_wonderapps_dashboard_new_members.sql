-- ARK-84: one totals-only view of platform.member_sources for the WonderApps portal.
--
-- What the portal reads: how many people joined, by day and source. The portal's login exists on
-- the live database only; elsewhere a role that can't sign in stands in for it.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'wonderapps_dashboard') then
    create role wonderapps_dashboard nologin;
  end if;
end $$;

create schema if not exists wonderapps_dashboard;
revoke all on schema wonderapps_dashboard from public, anon, authenticated;

-- The owner's own test accounts on real mail addresses. Ids only, never an address.
create table wonderapps_dashboard.excluded_accounts (
  account_id text primary key,
  note text,
  added_at timestamptz not null default now()
);
alter table wonderapps_dashboard.excluded_accounts enable row level security;
revoke all on wonderapps_dashboard.excluded_accounts from public, anon, authenticated, service_role;

-- Runs as its owner on purpose: the portal's role can read these totals and none of the tables or
-- lists behind them. A member is one person with a usable account, counted once, on the day it
-- became usable. The rule is shared by the WonderApps apps; don't change it here alone.
create view wonderapps_dashboard.new_members_by_source with (security_barrier = true) as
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
  and not exists (select 1 from platform.admins a where a.user_id = u.id and a.revoked_at is null)
  and not exists (select 1 from wonderapps_dashboard.excluded_accounts e where e.account_id = u.id::text)
  and coalesce(u.email, '') !~* '@([^@]+\.)?(example\.(com|org|net)|example|test|invalid|localhost)$'
  -- People only in demo or sandbox businesses. Someone in no business yet still counts.
  and (
    not exists (select 1 from core.business_members m where m.user_id = u.id)
    or exists (
      select 1 from core.business_members m
      where m.user_id = u.id
        and not exists (select 1 from core.demo_seed_batches d where d.business_id = m.business_id)
        and not exists (select 1 from platform.business_environments e where e.business_id = m.business_id and e.environment = 'sandbox')
    )
  )
group by 1, 2, 3, 4, 5;

revoke all on wonderapps_dashboard.new_members_by_source from public, anon, authenticated, service_role;
grant usage on schema wonderapps_dashboard to wonderapps_dashboard;
grant select on wonderapps_dashboard.new_members_by_source to wonderapps_dashboard;
