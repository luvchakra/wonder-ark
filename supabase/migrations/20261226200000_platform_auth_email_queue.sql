-- ARK-83: hands each account email (sign-up, password reset...) from Supabase Auth to the app
-- through the database.
--
-- Auth's Send Email Hook first called the app directly. Auth waits 5 seconds, and a server that
-- has to start first can take longer: the sign-up was then refused and its emailed link was dead.
-- Now the hook calls platform.queue_auth_email(), which notes the email here and lets pg_net post
-- it to the app after Auth's own transaction commits. Auth never waits for a server or a mailbox,
-- and nothing is sent for a request that was rolled back.
--
-- The row is also the proof that Auth asked: the app sends only for an id it finds here, with the
-- same content, once (claimed in /api/webhooks/auth-email). It never holds the address or link.

-- Supabase has pg_net; the plain Postgres used by the tests has a stand-in instead.
do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net;
  end if;
end $$;

create table platform.auth_emails (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (char_length(kind) <= 60),
  body_sha256 text not null,
  -- queued: posted to the app. sending: the app took it. Then how the mail server answered.
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed', 'unknown')),
  message_id text,
  reason text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index auth_emails_created_at_idx on platform.auth_emails (created_at);

alter table platform.auth_emails enable row level security;
revoke all on platform.auth_emails from public, anon, authenticated;
grant all on platform.auth_emails to service_role;

-- Where the app is. Empty until the hook is set up (docs/ops/deployment-setup.md); the test site
-- stays empty, so it can never send.
create table platform.auth_email_settings (
  id boolean primary key default true check (id),
  app_url text not null check (app_url ~ '^https?://[^/?#@]+$')
);
alter table platform.auth_email_settings enable row level security;
revoke all on platform.auth_email_settings from public, anon, authenticated;
grant all on platform.auth_email_settings to service_role;

create function platform.queue_auth_email(event jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_app_url text;
  v_id uuid;
begin
  select app_url into v_app_url from platform.auth_email_settings;
  if v_app_url is null then
    raise exception 'platform.auth_email_settings is empty, so account emails have nowhere to go.';
  end if;

  delete from platform.auth_emails where created_at < now() - interval '30 days';

  insert into platform.auth_emails (kind, body_sha256)
  values (
    left(coalesce(event #>> '{email_data,email_action_type}', 'unknown'), 60),
    encode(sha256(convert_to(event::text, 'UTF8')), 'hex')
  )
  returning id into v_id;

  perform net.http_post(
    url := v_app_url || '/api/webhooks/auth-email',
    body := event,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-auth-email-id', v_id::text),
    timeout_milliseconds := 60000
  );
  return '{}'::jsonb;
end;
$$;

revoke execute on function platform.queue_auth_email(jsonb) from public, anon, authenticated, service_role;
grant usage on schema platform to supabase_auth_admin;
grant execute on function platform.queue_auth_email(jsonb) to supabase_auth_admin;
