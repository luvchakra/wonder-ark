-- PLATFORM-P1-19.2 (owner, 2026-12-29): the Feedback button also takes complaints. Each message
-- says which it is; everything sent before today was feedback.
--
-- The new four-argument submit_feedback() holds the rules. The three-argument one stays, passing
-- everything on as feedback, so the version of the app that is live while this runs keeps working.

alter table platform.user_feedback
  add column kind text not null default 'feedback' check (kind in ('feedback', 'complaint'));

create function platform.submit_feedback(p_message text, p_page text, p_business_id uuid, p_kind text)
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

  insert into platform.user_feedback (user_id, business_id, message, page, kind)
  values (v_user, p_business_id, btrim(p_message), p_page, p_kind);
end;
$$;

revoke execute on function platform.submit_feedback(text, text, uuid, text) from public, anon;
grant execute on function platform.submit_feedback(text, text, uuid, text) to authenticated;

create or replace function platform.submit_feedback(p_message text, p_page text, p_business_id uuid)
returns void
language sql
security definer
set search_path = platform
as $$
  select platform.submit_feedback(p_message, p_page, p_business_id, 'feedback');
$$;
