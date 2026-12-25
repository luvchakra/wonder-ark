-- PLATFORM-P1-19.1 (owner, 2026-12-25): signed-in users can send feedback about the app, a
-- platform admin reads it in the portal, and one switch there turns it off for everyone.
--
-- platform.user_feedback is control-plane data: messages to whoever runs WonderArk, not a
-- business's own records. A signed-in user writes only through submit_feedback() and reads
-- nothing back; the portal reads with the service role after requireSuperadmin().
-- Distinct from discovery.prospect_feedback (a business's notes on whether a prospect fits).

create table platform.user_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete set null,
  business_id uuid references core.businesses (id) on delete set null,
  message text not null check (btrim(message) <> '' and char_length(message) <= 2000),
  -- Which screen it was sent from: a path, never a query string.
  page text check (page ~ '^/' and page !~ '[?#]' and char_length(page) <= 300),
  created_at timestamptz not null default now()
);

create index user_feedback_created_at_idx on platform.user_feedback (created_at desc);
create index user_feedback_user_id_idx on platform.user_feedback (user_id, created_at);
create index user_feedback_business_id_idx on platform.user_feedback (business_id);

alter table platform.user_feedback enable row level security;
revoke all on platform.user_feedback from public, anon, authenticated;
grant all on platform.user_feedback to service_role;

create table platform.feedback_settings (
  id boolean primary key default true check (id),
  enabled boolean not null default true,
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);

create index feedback_settings_updated_by_idx on platform.feedback_settings (updated_by);
insert into platform.feedback_settings default values;

alter table platform.feedback_settings enable row level security;

-- Every signed-in page asks whether to show the button; nothing here is sensitive.
create policy "signed-in users can read feedback settings" on platform.feedback_settings
  for select to authenticated using (true);

revoke all on platform.feedback_settings from public, anon, authenticated;
grant select on platform.feedback_settings to authenticated;
grant all on platform.feedback_settings to service_role;

create function platform.submit_feedback(p_message text, p_page text, p_business_id uuid)
returns void
language plpgsql
security definer
set search_path = platform
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Sign in to send feedback.' using errcode = '42501';
  end if;
  if not exists (select 1 from platform.feedback_settings where enabled) then
    raise exception 'Feedback is turned off.' using errcode = 'FB001';
  end if;
  if p_business_id is not null and p_business_id not in (select core.user_business_ids()) then
    raise exception 'Not a member of this business.' using errcode = '42501';
  end if;

  -- One at a time per user, so the hourly limit can't be passed by sending in parallel.
  perform pg_advisory_xact_lock(hashtextextended('user_feedback:' || v_user::text, 0));
  if (select count(*) from platform.user_feedback where user_id = v_user and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'Too much feedback in an hour.' using errcode = 'FB002';
  end if;

  insert into platform.user_feedback (user_id, business_id, message, page)
  values (v_user, p_business_id, btrim(p_message), p_page);
end;
$$;

revoke execute on function platform.submit_feedback(text, text, uuid) from public, anon;
grant execute on function platform.submit_feedback(text, text, uuid) to authenticated;

create function platform.set_feedback_enabled(p_enabled boolean, p_reason text)
returns void
language plpgsql
security definer
set search_path = platform
as $$
declare
  v_before platform.feedback_settings;
  v_after platform.feedback_settings;
begin
  if not platform.is_superadmin() then
    raise exception 'Forbidden: only a SUPERADMIN can switch feedback.' using errcode = '42501';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'A reason is required.';
  end if;

  select * into v_before from platform.feedback_settings where id for update;
  update platform.feedback_settings
    set enabled = p_enabled, updated_by = auth.uid(), updated_at = now()
    where id
    returning * into v_after;

  perform platform.write_platform_audit_log(
    auth.uid(), 'updated', 'feedback_settings', 'feedback', 'normal', btrim(p_reason), to_jsonb(v_before), to_jsonb(v_after)
  );
end;
$$;

revoke execute on function platform.set_feedback_enabled(boolean, text) from public, anon;
grant execute on function platform.set_feedback_enabled(boolean, text) to authenticated;
