-- ARK-84: the list of accounts on the WonderApps portal's Users page, one row per account.
--
-- Runs as its owner on purpose, like new_members_by_source: the portal's role reads these ten columns
-- and none of the tables behind them. Facts about an account and counts only. Never add a password,
-- token, key, code, sign-in link, card detail or IP address, or anything people write or keep in the
-- app. Our own and test accounts are out, and so are the demo and test businesses of everyone else.
create view wonderapps_dashboard.users_list with (security_barrier = true) as
with hidden as materialized (
  select o.id from wonderapps_dashboard.left_out o
),
memberships as (
  select m.user_id, m.business_id, coalesce(r.name, initcap(replace(m.role, '_', ' '))) as role
  from core.business_members m
  left join core.roles r on r.id = m.role_id
  where m.status in ('active', 'suspended')
    and not exists (select 1 from hidden h where h.id = m.business_id::text)
),
business_facts as (
  select
    b.id,
    b.name,
    coalesce(o.industry, b.industry) as industry,
    coalesce(o.website, b.website) as website,
    coalesce(o.country, c.country) as country,
    case when b.disabled_at is not null then 'disabled' else b.status end as status,
    pl.name as plan,
    s.status as plan_status,
    s.trial_end
  from core.businesses b
  left join core.business_settings bs on bs.business_id = b.id
  left join platform.plans pl on pl.key = bs.plan
  left join platform.organization_profiles o on o.business_id = b.id
  left join gst.compliance_profiles c on c.business_id = b.id
  left join lateral (
    select sub.status, sub.trial_end
    from platform.subscriptions sub
    where sub.business_id = b.id
      and sub.environment = 'live'
      and sub.status in ('trialing', 'active', 'past_due', 'paused', 'cancel_scheduled', 'unpaid')
    order by sub.created_at desc
    limit 1
  ) s on true
),
business as (
  select
    m.user_id,
    count(*) as businesses,
    string_agg(distinct f.name, ', ') as names,
    string_agg(distinct m.role, ', ') as roles,
    string_agg(distinct f.industry, ', ') as industries,
    string_agg(distinct f.website, ', ') as websites,
    string_agg(distinct f.country, ', ') as countries,
    string_agg(distinct f.status, ', ') as statuses,
    string_agg(distinct f.plan, ', ') as plans,
    string_agg(distinct f.plan_status, ', ') as plan_statuses,
    max(f.trial_end) as trial_end
  from memberships m
  join business_facts f on f.id = m.business_id
  group by m.user_id
),
modules as (
  select m.user_id, string_agg(distinct mo.name, ', ') as names
  from memberships m
  join core.licenses l on l.business_id = m.business_id and l.status = 'active'
  join core.modules mo on mo.key = l.module_key
  group by m.user_id
),
colleagues as (
  select mine.user_id, count(distinct theirs.user_id) as members
  from memberships mine
  join memberships theirs on theirs.business_id = mine.business_id
  group by mine.user_id
),
documents as (
  select
    d.created_by as user_id,
    count(*) filter (where d.doc_type = 'invoice') as invoices,
    count(*) filter (where d.doc_type = 'estimate') as estimates,
    count(*) filter (where d.doc_type not in ('invoice', 'estimate')) as others
  from core.documents d
  group by d.created_by
),
jobs as (select j.created_by as user_id, count(*) as n from fsm.jobs j group by j.created_by),
payments as (
  select p.created_by as user_id, count(*) as n from core.payments p where p.voided_at is null group by p.created_by
),
messages as (
  select m.created_by as user_id, count(*) as n
  from core.messages m
  where m.direction = 'outbound' and m.status in ('sent', 'delivered')
  group by m.created_by
),
content as (select c.created_by as user_id, count(*) as n from discovery.marketing_content c group by c.created_by),
campaigns as (select c.created_by as user_id, count(*) as n from discovery.outreach_campaigns c group by c.created_by),
files as (select a.uploaded_by as user_id, count(*) as n from core.attachments a group by a.uploaded_by),
feedback as (select f.user_id, count(*) as n from platform.user_feedback f group by f.user_id),
actions as (
  select a.actor_id as user_id, count(*) as n, max(a.created_at) as last_at from core.audit_log a group by a.actor_id
),
visits as (
  -- Supabase keeps this one in UTC, without a time zone.
  select s.user_id, max(s.refreshed_at) at time zone 'UTC' as last_at from auth.sessions s group by s.user_id
),
terms as (select t.user_id, max(t.accepted_at) as last_at from platform.policy_acceptances t group by t.user_id)
select
  u.id::text as id,
  coalesce(nullif(trim(p.full_name), ''), nullif(trim(u.raw_user_meta_data ->> 'full_name'), '')) as name,
  u.email::text as email,
  u.created_at as joined_at,
  greatest(u.last_sign_in_at, visits.last_at, actions.last_at) as last_seen_at,
  (select string_agg(x.provider, ', ' order by x.provider)
   from jsonb_array_elements_text(
     case when jsonb_typeof(u.raw_app_meta_data -> 'providers') = 'array' then u.raw_app_meta_data -> 'providers' end
   ) as x(provider)) as sign_in_method,
  coalesce(src.source, 'unknown') as source,
  business.plans as plan,
  case
    when u.banned_until > now() then 'blocked'
    when u.email_confirmed_at is null then 'email not confirmed'
    else 'active'
  end as status,
  jsonb_strip_nulls(jsonb_build_object(
    'Role', business.roles,
    'Phone', coalesce(nullif(trim(p.phone), ''), nullif(trim(u.phone), '')),
    'Business name', business.names,
    'Businesses', coalesce(business.businesses, 0),
    'Members in business', colleagues.members,
    'Business status', business.statuses,
    'Industry', business.industries,
    'Website', business.websites,
    'Country', business.countries,
    'Modules', modules.names,
    'Plan status', business.plan_statuses,
    'Trial ends', (business.trial_end at time zone 'Asia/Kolkata')::date,
    'Email confirmed', u.email_confirmed_at is not null,
    'Terms accepted on', (terms.last_at at time zone 'Asia/Kolkata')::date,
    'Pilot user', exists (select 1 from platform.pilot_users pu where pu.user_id = u.id),
    'Source type', src.medium,
    'Source campaign', src.campaign,
    'First page', src.landing,
    'Invoices made', coalesce(documents.invoices, 0),
    'Estimates made', coalesce(documents.estimates, 0),
    'Other sales and purchase documents', coalesce(documents.others, 0),
    'Payments recorded', coalesce(payments.n, 0),
    'Jobs made', coalesce(jobs.n, 0),
    'Messages sent', coalesce(messages.n, 0),
    'Marketing content made', coalesce(content.n, 0),
    'Email campaigns made', coalesce(campaigns.n, 0),
    'Files uploaded', coalesce(files.n, 0),
    'Feedback sent', coalesce(feedback.n, 0),
    'Actions recorded', coalesce(actions.n, 0)
  )) as details
from auth.users u
left join core.user_profiles p on p.id = u.id
left join platform.member_sources src on src.user_id = u.id
left join business on business.user_id = u.id
left join modules on modules.user_id = u.id
left join colleagues on colleagues.user_id = u.id
left join documents on documents.user_id = u.id
left join jobs on jobs.user_id = u.id
left join payments on payments.user_id = u.id
left join messages on messages.user_id = u.id
left join content on content.user_id = u.id
left join campaigns on campaigns.user_id = u.id
left join files on files.user_id = u.id
left join feedback on feedback.user_id = u.id
left join actions on actions.user_id = u.id
left join visits on visits.user_id = u.id
left join terms on terms.user_id = u.id
where u.deleted_at is null
  and not exists (select 1 from hidden h where h.id = u.id::text);

revoke all on wonderapps_dashboard.users_list from public, anon, authenticated, service_role;
grant select on wonderapps_dashboard.users_list to wonderapps_dashboard;
