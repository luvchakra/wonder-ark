-- PLATFORM-P1-19.3 (owner, 2026-12-29): each message also becomes a customer ticket in the
-- WonderApps ticket system. The live server hands it over after saving it
-- (packages/core/src/feedback/tickets.ts); this keeps track of what is still to be handed over.
--
-- Switched off here. While it is off, new messages are marked 'none', so switching it on later
-- never sends an older message. To switch it on:
--   update platform.feedback_settings set tickets_enabled = true;

alter table platform.feedback_settings
  add column tickets_enabled boolean not null default false,
  -- Set when the ticket system asks us to wait.
  add column tickets_paused_until timestamptz;

alter table platform.user_feedback
  -- none: not for the ticket system. waiting: to be handed over. sent: has a ticket.
  -- failed: refused, or a week without success. forget: its sender's account was deleted, so the
  -- ticket system must drop the text. forgotten: it has.
  add column ticket_state text not null default 'none'
    check (ticket_state in ('none', 'waiting', 'sent', 'failed', 'forget', 'forgotten')),
  add column ticket_state_at timestamptz not null default now(),
  add column ticket_number text check (char_length(ticket_number) <= 40),
  -- Why the last try failed: an answer code or "no answer". Never the message.
  add column ticket_error text check (char_length(ticket_error) <= 40);

create index user_feedback_ticket_state_idx on platform.user_feedback (created_at)
  where ticket_state in ('waiting', 'forget', 'failed');

create or replace function platform.submit_feedback(p_message text, p_page text, p_business_id uuid, p_kind text)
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

  insert into platform.user_feedback (user_id, business_id, message, page, kind, ticket_state)
  select v_user, p_business_id, btrim(p_message), p_page, p_kind,
         case when s.tickets_enabled then 'waiting' else 'none' end
  from platform.feedback_settings s;
end;
$$;

-- Deleting an account clears user_id on its messages. Any of them that may have reached the
-- ticket system, a timed-out try included, must be forgotten there.
create function platform.forget_feedback_ticket()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.user_id is not null and new.user_id is null and old.ticket_state in ('waiting', 'sent', 'failed') then
    new.ticket_state := 'forget';
    new.ticket_state_at := now();
    new.ticket_error := null;
  end if;
  return new;
end;
$$;

revoke execute on function platform.forget_feedback_ticket() from public, anon, authenticated;

create trigger forget_feedback_ticket
  before update of user_id on platform.user_feedback
  for each row execute function platform.forget_feedback_ticket();
