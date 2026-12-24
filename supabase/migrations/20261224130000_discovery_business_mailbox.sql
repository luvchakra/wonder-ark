-- DISC-CAMP-P0-02.5: one sending mailbox per business, connected once in settings
-- (docs/plan/19-DISCOVERY-OUTREACH-CAMPAIGNS.md).
--
-- Until now each offering (workspace) had a mailbox of its own, so a business entered the
-- same address and password again for every offering. The mailbox now belongs to the
-- business and every offering of it sends from it.
--
--   * An already connected mailbox becomes its business's mailbox as it is: same row, same
--     encrypted password, still verified. Nobody enters it again.
--   * The mailbox's daily limit now holds across all of the business's offerings, because
--     it is one mailbox at one mail provider.
--   * How far replies were read is kept per offering (sender_mailbox_reads): each offering
--     looks in the shared inbox only for the people it wrote to, so one offering's read
--     must not move another's position.
--
-- Safe to run before the code that uses it is deployed: the earlier code reads and writes
-- the row by workspace_id, which stays, and a row it inserts gets its business here.

-- ---------------------------------------------------------------------------------------
-- The mailbox belongs to a business
-- ---------------------------------------------------------------------------------------

alter table discovery.sender_mailboxes
  add column business_id uuid references core.businesses (id) on delete cascade;

update discovery.sender_mailboxes set business_id = discovery.business_id_of_workspace(workspace_id);

-- A business that connected the same address on several offerings keeps one row, the
-- verified one first. Different addresses are a choice for a person, so this stops there
-- and changes nothing.
do $$
begin
  if exists (select 1 from discovery.sender_mailboxes group by business_id having count(distinct lower(from_email)) > 1) then
    raise exception 'A business has different mailboxes on its offerings. Choose the one to keep before running this.';
  end if;
end $$;
delete from discovery.sender_mailboxes m
using (
  select id, row_number() over (partition by business_id order by (status = 'verified') desc, verified_at desc nulls last, created_at desc) as n
  from discovery.sender_mailboxes
) ranked
where ranked.id = m.id and ranked.n > 1;

alter table discovery.sender_mailboxes
  alter column business_id set not null,
  add constraint sender_mailboxes_business_id_key unique (business_id),
  alter column workspace_id drop not null,
  -- Deleting the offering it was first connected on must not disconnect the others.
  drop constraint sender_mailboxes_workspace_id_fkey,
  add constraint sender_mailboxes_workspace_id_fkey
    foreign key (workspace_id) references discovery.workspaces (id) on delete set null;

comment on column discovery.sender_mailboxes.workspace_id is
  'Earlier rows only: the offering the mailbox was first connected on. The mailbox is the business''s (business_id).';
comment on column discovery.sender_mailboxes.last_seen_uid is 'No longer used: see discovery.sender_mailbox_reads.';
comment on column discovery.sender_mailboxes.last_seen_uid_validity is 'No longer used: see discovery.sender_mailbox_reads.';

-- secret_encrypted stays unreadable: only the new column is added to what a member reads.
grant select (business_id) on discovery.sender_mailboxes to authenticated;

drop policy "members can view the sender mailbox of their workspaces" on discovery.sender_mailboxes;
drop policy "members can connect a sender mailbox in their workspaces" on discovery.sender_mailboxes;
drop policy "members can update the sender mailbox of their workspaces" on discovery.sender_mailboxes;
drop policy "members can remove the sender mailbox of their workspaces" on discovery.sender_mailboxes;
create policy "members can view the sender mailbox of their businesses"
  on discovery.sender_mailboxes for select
  using (business_id in (select discovery.readable_business_ids()));
create policy "members can connect a sender mailbox for their businesses"
  on discovery.sender_mailboxes for insert
  with check (business_id in (select discovery.writable_business_ids()));
create policy "members can update the sender mailbox of their businesses"
  on discovery.sender_mailboxes for update
  using (business_id in (select discovery.writable_business_ids()))
  with check (business_id in (select discovery.writable_business_ids()));
create policy "members can remove the sender mailbox of their businesses"
  on discovery.sender_mailboxes for delete
  using (business_id in (select discovery.writable_business_ids()));

-- ---------------------------------------------------------------------------------------
-- How far each offering has read the shared inbox
-- ---------------------------------------------------------------------------------------

create table discovery.sender_mailbox_reads (
  workspace_id uuid primary key references discovery.workspaces (id) on delete cascade,
  mailbox_id uuid not null references discovery.sender_mailboxes (id) on delete cascade,
  -- The highest IMAP UID already looked at for this offering, so a message is read once.
  last_seen_uid bigint,
  last_seen_uid_validity bigint,
  updated_at timestamptz not null default now()
);
create index sender_mailbox_reads_mailbox_id_idx on discovery.sender_mailbox_reads (mailbox_id);

alter table discovery.sender_mailbox_reads enable row level security;
create policy "members can view their offerings' mailbox reading positions"
  on discovery.sender_mailbox_reads for select
  using (workspace_id in (select discovery.readable_workspace_ids()));
-- Written by the tick only.
revoke all on discovery.sender_mailbox_reads from anon, authenticated;
grant select on discovery.sender_mailbox_reads to authenticated;
grant all on discovery.sender_mailbox_reads to service_role;

insert into discovery.sender_mailbox_reads (workspace_id, mailbox_id, last_seen_uid, last_seen_uid_validity)
select workspace_id, id, last_seen_uid, last_seen_uid_validity
from discovery.sender_mailboxes
where workspace_id is not null and last_seen_uid_validity is not null;

-- ---------------------------------------------------------------------------------------
-- The rules, by business instead of by offering
-- ---------------------------------------------------------------------------------------

create or replace function discovery.enforce_sender_mailbox_rules() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_member boolean := auth.uid() is not null;
begin
  -- A row saved for an offering belongs to that offering's business, whatever it says.
  if tg_op = 'INSERT' then
    if new.workspace_id is not null then
      new.business_id := discovery.business_id_of_workspace(new.workspace_id);
    end if;
    if v_member then
      new.status := 'unverified';
      new.verified_at := null;
      new.last_error := null;
      new.last_seen_uid := null;
      new.last_seen_uid_validity := null;
    end if;
    return new;
  end if;

  if new.business_id is distinct from old.business_id then
    raise exception 'A mailbox cannot be moved to another business.' using errcode = '42501';
  end if;
  -- It may only be cleared (the offering it was first connected on was deleted).
  if new.workspace_id is not null and new.workspace_id is distinct from old.workspace_id then
    raise exception 'A mailbox cannot be moved to another workspace.' using errcode = '42501';
  end if;
  if new.smtp_host is distinct from old.smtp_host or new.smtp_port is distinct from old.smtp_port
     or new.username is distinct from old.username or new.secret_encrypted is distinct from old.secret_encrypted
     or new.from_email is distinct from old.from_email then
    new.status := 'unverified';
    new.verified_at := null;
    new.last_error := null;
  elsif v_member then
    new.status := old.status;
    new.verified_at := old.verified_at;
    new.last_error := old.last_error;
  end if;
  -- Another inbox: every offering reads it from the start of its own campaigns.
  if new.imap_host is distinct from old.imap_host or new.username is distinct from old.username then
    delete from discovery.sender_mailbox_reads r where r.mailbox_id = new.id;
    new.last_seen_uid := null;
    new.last_seen_uid_validity := null;
  elsif v_member then
    new.last_seen_uid := old.last_seen_uid;
    new.last_seen_uid_validity := old.last_seen_uid_validity;
  end if;
  new.updated_at := now();
  return new;
end; $$;
revoke execute on function discovery.enforce_sender_mailbox_rules() from public, anon, authenticated;

-- As before (20261112140000), but any verified mailbox of the business will do.
create or replace function discovery.enforce_outreach_campaign_rules() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'A campaign starts as a draft.' using errcode = '42501';
    end if;
    -- A new campaign has nothing to have been previewed.
    new.preview_confirmed_at := null;
    new.preview_confirmed_by := null;
    return new;
  end if;

  if new.workspace_id <> old.workspace_id then
    raise exception 'A campaign cannot be moved to another workspace.' using errcode = '42501';
  end if;
  if old.status = 'completed' and new.status <> 'completed' then
    raise exception 'A completed campaign cannot be started again.' using errcode = '42501';
  end if;
  if new.status = 'draft' and old.status <> 'draft' then
    raise exception 'A launched campaign cannot go back to draft.' using errcode = '42501';
  end if;

  -- What the preview showed. If any of it changes, the preview no longer describes the
  -- campaign, so its confirmation goes, even if this same update tries to set one.
  if new.audience is distinct from old.audience
     or new.send_days is distinct from old.send_days
     or new.send_from_hour is distinct from old.send_from_hour
     or new.send_to_hour is distinct from old.send_to_hour
     or new.timezone is distinct from old.timezone
     or new.auto_enroll is distinct from old.auto_enroll
     or new.include_unverified is distinct from old.include_unverified
     or new.personal_opening is distinct from old.personal_opening
     or new.daily_limit is distinct from old.daily_limit then
    new.preview_confirmed_at := null;
    new.preview_confirmed_by := null;
  elsif new.preview_confirmed_at is not null and old.preview_confirmed_at is null then
    -- Confirming: it is the person doing it, now. A member cannot confirm as someone else.
    new.preview_confirmed_at := now();
    new.preview_confirmed_by := coalesce(auth.uid(), new.preview_confirmed_by);
  elsif new.preview_confirmed_at is not null then
    -- An existing confirmation cannot be re-dated or re-attributed.
    new.preview_confirmed_at := old.preview_confirmed_at;
    new.preview_confirmed_by := old.preview_confirmed_by;
  else
    new.preview_confirmed_by := null;
  end if;

  if new.status = 'active' and old.status <> 'active' then
    if new.preview_confirmed_at is null then
      raise exception 'Preview the campaign and confirm it before activating it.' using errcode = '42501';
    end if;
    if not exists (select 1 from discovery.sender_mailboxes m
                   where m.business_id = discovery.business_id_of_workspace(new.workspace_id) and m.status = 'verified') then
      raise exception 'Connect and verify a mailbox before launching a campaign.' using errcode = '42501';
    end if;
    if not exists (select 1 from discovery.outreach_campaign_steps s where s.campaign_id = new.id) then
      raise exception 'A campaign needs at least one step before it is launched.' using errcode = '42501';
    end if;
    if old.status = 'draft' then
      new.launched_at := now();
      new.launched_by := auth.uid();
    end if;
    new.pause_reason := null;
  end if;
  if new.status <> 'draft' then
    new.launched_at := coalesce(new.launched_at, old.launched_at);
    new.launched_by := coalesce(old.launched_by, new.launched_by);
  end if;
  new.updated_at := now();
  return new;
end; $$;
revoke execute on function discovery.enforce_outreach_campaign_rules() from public, anon, authenticated;

-- A different From name or address: every campaign of the business that is not running was
-- previewed with another one.
create or replace function discovery.clear_outreach_preview_on_mailbox_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.from_email is distinct from old.from_email or new.from_name is distinct from old.from_name then
    update discovery.outreach_campaigns
    set preview_confirmed_at = null, preview_confirmed_by = null
    where workspace_id in (select w.id from discovery.workspaces w
                           join discovery.products p on p.id = w.product_id
                           where p.business_id = new.business_id)
      and status in ('draft', 'paused') and preview_confirmed_at is not null;
  end if;
  return null;
end; $$;
revoke execute on function discovery.clear_outreach_preview_on_mailbox_change() from public, anon, authenticated;

-- As before (20261112140000), but the mailbox and its daily limit are the business's: the
-- day's sends of all its offerings are counted, under a lock per business.
create or replace function discovery.claim_outreach_send(p_enrollment_id uuid, p_step_id uuid, p_skip_reason text default null)
returns table (id uuid, status text, reason text, created boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_enrollment discovery.outreach_enrollments;
  v_campaign discovery.outreach_campaigns;
  v_step discovery.outreach_campaign_steps;
  v_existing discovery.outreach_sends;
  v_row discovery.outreach_sends;
  v_business_id uuid;
  v_limit integer;
  v_day date;
  v_deferred text;
begin
  select * into v_enrollment from discovery.outreach_enrollments e where e.id = p_enrollment_id;
  if not found then
    raise exception 'Enrollment not found.' using errcode = '23503';
  end if;
  select * into v_step from discovery.outreach_campaign_steps s
  where s.id = p_step_id and s.campaign_id = v_enrollment.campaign_id;
  if not found then
    raise exception 'Step not found in this campaign.' using errcode = '23503';
  end if;

  -- The mailbox is the business's, so claims are counted one at a time per business.
  v_business_id := discovery.business_id_of_workspace(v_enrollment.workspace_id);
  perform pg_advisory_xact_lock(hashtextextended('discovery.outreach_sends:' || coalesce(v_business_id, v_enrollment.workspace_id)::text, 0));

  select * into v_existing from discovery.outreach_sends s
  where s.enrollment_id = p_enrollment_id and s.step_id = p_step_id;
  if found then
    return query select v_existing.id, v_existing.status, v_existing.reason, false;
    return;
  end if;

  -- Re-read under the lock: a pause or a stop may have landed while this call waited.
  select * into v_enrollment from discovery.outreach_enrollments e where e.id = p_enrollment_id;
  select * into v_campaign from discovery.outreach_campaigns c where c.id = v_enrollment.campaign_id;

  begin
    v_day := (now() at time zone v_campaign.timezone)::date;
  exception when others then
    v_day := (now() at time zone 'UTC')::date;
  end;

  if v_business_id is null or not exists (
       select 1 from core.licenses l
       where l.business_id = v_business_id and l.module_key = 'discovery' and l.status = 'active') then
    v_deferred := 'not_licensed';
  elsif v_campaign.status <> 'active' then
    v_deferred := 'campaign_not_active';
  elsif v_enrollment.status <> 'active' then
    v_deferred := 'enrollment_not_active';
  elsif v_enrollment.next_step_position <> v_step.position then
    v_deferred := 'not_next_step';
  elsif p_skip_reason is null then
    select m.daily_limit into v_limit from discovery.sender_mailboxes m
    where m.business_id = v_business_id and m.status = 'verified';
    if v_limit is null then
      v_deferred := 'mailbox_not_verified';
    elsif (select count(*) from discovery.outreach_sends s
           where s.workspace_id in (select w.id from discovery.workspaces w
                                    join discovery.products p on p.id = w.product_id
                                    where p.business_id = v_business_id)
             and s.local_day = v_day and s.status <> 'skipped') >= v_limit then
      v_deferred := 'daily_limit';
    elsif v_campaign.daily_limit is not null
          and (select count(*) from discovery.outreach_sends s
               where s.campaign_id = v_campaign.id and s.local_day = v_day and s.status <> 'skipped') >= v_campaign.daily_limit then
      v_deferred := 'campaign_daily_limit';
    end if;
  end if;

  if v_deferred is not null then
    return query select null::uuid, 'deferred'::text, v_deferred, false;
    return;
  end if;

  insert into discovery.outreach_sends (enrollment_id, step_id, campaign_id, workspace_id, status, reason, local_day, finished_at)
  values (
    p_enrollment_id, p_step_id, v_enrollment.campaign_id, v_enrollment.workspace_id,
    case when p_skip_reason is null then 'requested' else 'skipped' end, p_skip_reason, v_day,
    case when p_skip_reason is null then null else now() end
  )
  returning * into v_row;

  return query select v_row.id, v_row.status, v_row.reason, true;
end;
$$;

revoke execute on function discovery.claim_outreach_send(uuid, uuid, text) from public, anon, authenticated;
grant execute on function discovery.claim_outreach_send(uuid, uuid, text) to service_role;
