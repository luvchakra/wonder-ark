-- PLATFORM-P1-21.3: invite links for pilot users, who may sign up and sign in while everyone
-- else sees "Coming soon" (20261228160000).
--
-- A superadmin makes a link. Someone who opens it types their email address, and the server
-- calls platform.admit_pilot() to hold a place for that address for an hour. The account is
-- then made in the ordinary way, with a password or through Google. The triggers below, not
-- the page, turn the held place into a pilot user, and count it. An address nobody was let in
-- with is refused like any other.
--
-- Only hashes of links are kept, so a link can be read once, when it is made. Switching a link
-- off, its end date and its limit stop new pilots; people who already joined stay pilots.

create table platform.pilot_invites (
  id uuid primary key default gen_random_uuid(),
  label text not null check (btrim(label) <> '' and char_length(label) <= 100),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  max_uses integer check (max_uses between 1 and 1000),
  uses integer not null default 0,
  expires_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid references auth.users (id) on delete set null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index pilot_invites_created_by_idx on platform.pilot_invites (created_by);
create index pilot_invites_revoked_by_idx on platform.pilot_invites (revoked_by);

create table platform.pilot_users (
  user_id uuid primary key references auth.users (id) on delete cascade,
  invite_id uuid not null references platform.pilot_invites (id),
  created_at timestamptz not null default now()
);
create index pilot_users_invite_id_idx on platform.pilot_users (invite_id);

create table platform.pilot_admissions (
  email text primary key check (email = lower(btrim(email)) and char_length(email) <= 254),
  invite_id uuid not null references platform.pilot_invites (id) on delete cascade,
  expires_at timestamptz not null
);
create index pilot_admissions_invite_id_idx on platform.pilot_admissions (invite_id);

-- Closed to every signed-in user, superadmins included: the portal reads through the server.
alter table platform.pilot_invites enable row level security;
alter table platform.pilot_users enable row level security;
alter table platform.pilot_admissions enable row level security;
revoke all on platform.pilot_invites, platform.pilot_users, platform.pilot_admissions from public, anon, authenticated, service_role;
grant select on platform.pilot_invites, platform.pilot_users to service_role;

create function platform.create_pilot_invite(p_token_hash text, p_label text, p_max_uses integer, p_expires_at timestamptz)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not platform.is_superadmin() then
    raise exception 'Forbidden: only a SUPERADMIN can create a pilot invite.' using errcode = '42501';
  end if;
  if p_expires_at <= now() then
    raise exception 'The end date must be in the future.' using errcode = '22023';
  end if;
  insert into platform.pilot_invites (token_hash, label, max_uses, expires_at, created_by)
  values (p_token_hash, btrim(p_label), p_max_uses, p_expires_at, auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function platform.create_pilot_invite(text, text, integer, timestamptz) from public, anon;
grant execute on function platform.create_pilot_invite(text, text, integer, timestamptz) to authenticated;

create function platform.revoke_pilot_invite(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not platform.is_superadmin() then
    raise exception 'Forbidden: only a SUPERADMIN can switch off a pilot invite.' using errcode = '42501';
  end if;
  update platform.pilot_invites set revoked_at = now(), revoked_by = auth.uid() where id = p_id and revoked_at is null;
end;
$$;
revoke execute on function platform.revoke_pilot_invite(uuid) from public, anon;
grant execute on function platform.revoke_pilot_invite(uuid) to authenticated;

create function platform.pilot_invite_usable(i platform.pilot_invites)
returns boolean
language sql
stable
set search_path = ''
as $$
  select i.revoked_at is null
    and (i.expires_at is null or i.expires_at > now())
    and (i.max_uses is null or i.uses < i.max_uses);
$$;
revoke execute on function platform.pilot_invite_usable(platform.pilot_invites) from public, anon, authenticated;

create function platform.is_pilot_invite_open(p_token_hash text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from platform.pilot_invites i where i.token_hash = p_token_hash and platform.pilot_invite_usable(i));
$$;
revoke execute on function platform.is_pilot_invite_open(text) from public, anon, authenticated;
grant execute on function platform.is_pilot_invite_open(text) to service_role;

-- Holds a place for an address. The answer depends on the link alone, never on the address.
create function platform.admit_pilot(p_token_hash text, p_email text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invite uuid;
begin
  delete from platform.pilot_admissions where expires_at < now();
  select i.id into v_invite from platform.pilot_invites i where i.token_hash = p_token_hash and platform.pilot_invite_usable(i);
  if not found then
    return false;
  end if;
  insert into platform.pilot_admissions (email, invite_id, expires_at)
  values (lower(btrim(p_email)), v_invite, now() + interval '1 hour')
  on conflict (email) do update set invite_id = excluded.invite_id, expires_at = excluded.expires_at;
  return true;
end;
$$;
revoke execute on function platform.admit_pilot(text, text) from public, anon, authenticated;
grant execute on function platform.admit_pilot(text, text) to service_role;

-- Turns a held place into a pilot user. One statement counts the use, so two people can't
-- both take the last one. Returns whether the person is a pilot now.
create function platform.claim_pilot_place(p_user uuid, p_email text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invite uuid;
begin
  if exists (select 1 from platform.pilot_users where user_id = p_user) then
    return true;
  end if;
  delete from platform.pilot_admissions
    where email = lower(btrim(p_email)) and expires_at > now()
    returning invite_id into v_invite;
  if v_invite is null then
    return false;
  end if;
  update platform.pilot_invites i set uses = i.uses + 1 where i.id = v_invite and platform.pilot_invite_usable(i);
  if not found then
    return false;
  end if;
  insert into platform.pilot_users (user_id, invite_id) values (p_user, v_invite);
  return true;
end;
$$;
revoke execute on function platform.claim_pilot_place(uuid, text) from public, anon, authenticated;

-- Whether the signed-in person is a pilot user.
create function platform.is_pilot()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from platform.pilot_users where user_id = auth.uid());
$$;
revoke execute on function platform.is_pilot() from public, anon;
grant execute on function platform.is_pilot() to authenticated;

-- For the server only, so a pilot who hasn't confirmed their email yet is told to, and can be
-- sent a new link, while everyone else still reads "Coming soon".
create function platform.is_pilot_email(p_email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from platform.pilot_users p join auth.users u on u.id = p.user_id
    where lower(u.email) = lower(btrim(p_email))
  );
$$;
revoke execute on function platform.is_pilot_email(text) from public, anon, authenticated;
grant execute on function platform.is_pilot_email(text) to service_role;

-- A new account: its place is claimed once the row exists, because pilot_users points at it.
create or replace function platform.refuse_account_while_closed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not platform.claim_pilot_place(new.id, new.email) and platform.public_sign_in_closed() then
    raise exception 'Sign-up is not open yet.' using errcode = '42501';
  end if;
  return null;
end;
$$;

-- A sign-in: someone who already had an account becomes a pilot here, after opening a link.
create or replace function platform.refuse_session_while_closed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not platform.claim_pilot_place(new.user_id, (select u.email from auth.users u where u.id = new.user_id))
     and platform.public_sign_in_closed()
     and not platform.is_superadmin(new.user_id)
     and not exists (
       select 1 from auth.sessions s
       where s.user_id = new.user_id
         -- refreshed_at is a plain timestamp in UTC.
         and greatest(s.created_at, s.refreshed_at at time zone 'UTC') > now() - interval '2 hours'
     ) then
    raise exception 'Sign-in is not open yet.' using errcode = '42501';
  end if;
  return new;
end;
$$;
