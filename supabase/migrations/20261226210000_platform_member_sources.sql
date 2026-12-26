-- ARK-84 (owner, 2026-12-26): where each new member came from, saved once when they sign up, and
-- one totals-only view of it for the WonderApps portal.
--
-- One row per account, never changed, gone with the account (the cascade below). Someone with no
-- row is "unknown" in the view; nothing is guessed. Never here: IP address, device, the full
-- address someone came from. The privacy policy says exactly this (apps/web/lib/legal-content.ts).

create table platform.member_sources (
  user_id uuid primary key references auth.users (id) on delete cascade,
  source text not null check (source in (
    'google', 'search', 'ai', 'youtube', 'instagram', 'facebook', 'linkedin', 'whatsapp', 'x',
    'reddit', 'email', 'wonderapps', 'share', 'other', 'direct'
  )),
  medium text check (medium ~ '^[a-z0-9-]{1,40}$'),
  campaign text check (campaign ~ '^[a-z0-9-]{1,40}$'),
  -- The app's own public pages (MEMBER_LANDINGS in packages/core/src/privacy/member-source.ts).
  landing text check (landing in ('/', '/pricing', '/careers', '/signup', '/login', '/terms', '/privacy', '/invite', 'other')),
  created_at timestamptz not null default now()
);

alter table platform.member_sources enable row level security;
-- Read for "Download my data"; written only by the function below.
revoke all on platform.member_sources from public, anon, authenticated, service_role;
grant select on platform.member_sources to service_role;

-- Saves it, once, for an account made in the last 24 hours. Someone a business invited is always
-- "share", whatever their browser says. Returns whether a row was written.
create function platform.record_member_source(p_user uuid, p_source text, p_medium text, p_campaign text, p_landing text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_invited boolean;
begin
  select lower(btrim(u.email)) into v_email
    from auth.users u where u.id = p_user and u.created_at > now() - interval '24 hours';
  if not found then
    return false;
  end if;

  v_invited := exists (
    select 1 from core.business_invitations i
    where i.email_normalized = v_email
      and (i.accepted_by = p_user or (i.status = 'pending' and i.expires_at > now()))
  );
  if p_source is null and not v_invited then
    return false;
  end if;

  insert into platform.member_sources (user_id, source, medium, campaign, landing)
  values (
    p_user,
    case when v_invited then 'share' else p_source end,
    case when v_invited then null else p_medium end,
    case when v_invited then null else p_campaign end,
    p_landing
  )
  on conflict (user_id) do nothing;
  return found;
end;
$$;

revoke execute on function platform.record_member_source(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function platform.record_member_source(uuid, text, text, text, text) to service_role;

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
