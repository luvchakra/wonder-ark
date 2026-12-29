-- Minimal stand-in for the pieces of a real Supabase project that migrations assume
-- exist (the `anon`/`authenticated`/`service_role` roles, `auth.users` + `auth.uid()`,
-- `storage.buckets`/`storage.objects` + `storage.foldername()`) but that a vanilla
-- Postgres instance doesn't provide. Used only to verify migrations against a local
-- Postgres when the real target project isn't reachable (see docs/PORT-PROVENANCE.md's
-- network note) -- never run this against a real Supabase project, which already has
-- the genuine versions of all of this.
do $$ begin
  if not exists (select from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select from pg_roles where rolname = 'service_role') then
    create role service_role nologin bypassrls;
  end if;
  if not exists (select from pg_roles where rolname = 'supabase_auth_admin') then
    create role supabase_auth_admin nologin;
  end if;
end $$;

create schema if not exists auth;
-- A real Supabase project grants USAGE on `auth` broadly (anon/authenticated/service_role
-- all call auth.uid()/auth.role() directly). Without this, a table column DEFAULT of
-- auth.uid() still works under a test role (that expression is parsed once, at DDL time,
-- by the migration-applying superuser, and stored pre-resolved in pg_attrdef -- no fresh
-- name lookup happens at INSERT time), but any FRESH SQL text containing `auth.uid()` --
-- typed directly, or inside a plpgsql function body that isn't SECURITY DEFINER, which
-- parses under the calling role -- fails with "permission denied for schema auth" purely
-- because of this stub's own gap, not because of anything wrong in the migration under
-- test. inventory.ship_stock_transfer() (SP-3b) is the first thing in this migration
-- timeline to hit that path, which is what surfaced this.
grant usage on schema auth to anon, authenticated, service_role;
create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text unique,
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  raw_app_meta_data jsonb,
  phone text,
  created_at timestamptz default now(),
  email_confirmed_at timestamptz,
  last_sign_in_at timestamptz,
  banned_until timestamptz,
  deleted_at timestamptz
);
-- Where Supabase keeps each sign-in; only what platform.refuse_session_while_closed reads.
create table if not exists auth.sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz default now(),
  refreshed_at timestamp
);
create or replace function auth.uid() returns uuid
language sql stable
as $func$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$func$;

-- pg_net's http_post, which only notes the request here (platform.queue_auth_email uses it).
create schema if not exists net;
create table if not exists net.http_request_queue (id bigserial primary key, url text, headers jsonb, body bytea, timeout_milliseconds int);
create or replace function net.http_post(url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb, headers jsonb default '{"Content-Type": "application/json"}'::jsonb, timeout_milliseconds int default 5000) returns bigint
language sql
as $func$
  insert into net.http_request_queue (url, headers, body, timeout_milliseconds) values (url, headers, convert_to(body::text, 'UTF8'), timeout_milliseconds) returning id
$func$;

create schema if not exists storage;
create table if not exists storage.buckets (
  id text primary key,
  name text not null,
  public boolean not null default false,
  file_size_limit bigint,
  allowed_mime_types text[]
);
create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name text
);
alter table storage.objects enable row level security;
create or replace function storage.foldername(name text) returns text[]
language sql immutable
as $func$
  select string_to_array(name, '/')
$func$;
