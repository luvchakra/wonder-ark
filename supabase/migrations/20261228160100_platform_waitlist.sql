-- PLATFORM-P1-21.2: people who leave their email address while sign-in shows "Coming soon".
--
-- Written by a public form through the server, read and removed by a superadmin in the portal
-- (packages/core/src/admin/platform-waitlist.ts). Only the address and when it was added are
-- kept. The privacy policy says so (apps/web/lib/legal-content.ts).

create table platform.waitlist (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(btrim(email)) and char_length(email) between 3 and 254 and email like '%_@_%'),
  created_at timestamptz not null default now()
);
create index waitlist_created_at_idx on platform.waitlist (created_at desc);

alter table platform.waitlist enable row level security;
-- No policy and no grant: nobody signed in or out reaches it, only the server.
revoke all on platform.waitlist from public, anon, authenticated, service_role;
grant select, delete on platform.waitlist to service_role;

-- Adds an address. An address already on the list gets the same answer as a new one. False
-- means the form took 500 new addresses in the last hour, which is abuse, not interest; the
-- limit for one visitor is the app's (apps/web/lib/careers-rate-limit.ts).
create function platform.join_waitlist(p_email text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from platform.waitlist where created_at > now() - interval '1 hour') >= 500 then
    return false;
  end if;
  insert into platform.waitlist (email) values (lower(btrim(p_email))) on conflict (email) do nothing;
  return true;
end;
$$;

revoke execute on function platform.join_waitlist(text) from public, anon, authenticated;
grant execute on function platform.join_waitlist(text) to service_role;
