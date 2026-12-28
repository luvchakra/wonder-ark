-- PLATFORM-P1-21.1: sign-up and sign-in show "Coming soon" until a superadmin opens them.
--
-- The switch is a row in the existing catalogue, platform.feature_flags ('public_sign_in'),
-- changed through its audited functions. The app refuses everyone but platform admins on its
-- own. These two triggers are for a person who skips the app and calls the sign-in service
-- directly with the public key.
--
-- They refuse only when the row exists and is off. With no row nothing changes, so this can
-- run while a version of the app that knows nothing about the switch is still live.
--
-- While it is off:
--   * no new account is created;
--   * a new session is given only to a platform admin (platform.admins), or to someone whose
--     session was in use in the last two hours. The app checks a signed-in person's current
--     password, and sets a new one, by opening a session, so without this they couldn't change
--     their password or delete their account. The app still refuses them at sign-in.
-- Refreshing an existing session creates none, so nobody is signed out. An admin listed only in
-- PLATFORM_ADMIN_EMAILS is unknown to the database: each needs a platform.admins row.

create function platform.public_sign_in_closed()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from platform.feature_flags
    where feature_key = 'public_sign_in'
      and not (
        enabled
        and (effective_from is null or now() >= effective_from)
        and (effective_to is null or now() <= effective_to)
      )
  );
$$;

revoke execute on function platform.public_sign_in_closed() from public, anon, authenticated;

create function platform.refuse_account_while_closed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if platform.public_sign_in_closed() then
    raise exception 'Sign-up is not open yet.' using errcode = '42501';
  end if;
  return null;
end;
$$;

revoke execute on function platform.refuse_account_while_closed() from public, anon, authenticated;

-- Refusing after the insert undoes the whole sign-up.
create trigger refuse_account_while_closed
  after insert on auth.users
  for each row execute function platform.refuse_account_while_closed();

create function platform.refuse_session_while_closed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if platform.public_sign_in_closed()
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

revoke execute on function platform.refuse_session_while_closed() from public, anon, authenticated;

create trigger refuse_session_while_closed
  before insert on auth.sessions
  for each row execute function platform.refuse_session_while_closed();
