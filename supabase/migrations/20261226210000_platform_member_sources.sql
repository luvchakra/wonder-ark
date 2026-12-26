-- ARK-84 (owner, 2026-12-26): where each new member came from, saved once when they sign up.
-- The WonderApps portal reads totals of it through the next migration, 20261226210100.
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
