-- ARK-35 (PLATFORM-P0-07.2) -- a module switched off for the whole platform is off in the
-- database too.
--
-- The app already refuses a module whose platform.modules status is 'disabled' or
-- 'maintenance' (no access) or 'read_only' (no changes): requireModule(). Row security
-- checked only the business's licence and the role, so a signed-in customer asking the
-- database directly still got answers. Every module table's policies go through the five
-- functions below, so the platform status is added here, once.
--
-- core.has_module()/has_module_write() keep answering "is this business licensed": the app
-- reads the platform status separately, to show the operator's message instead of an offer
-- to buy the module. Background jobs run as service_role and are not affected.

create function core.module_switched_on(p_module text, p_write boolean)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  -- No row means nobody has switched it off, as in getPlatformModuleStatus().
  select coalesce(
    (select m.status = 'available' or (m.status = 'read_only' and not p_write)
     from platform.modules m where m.module_key = p_module),
    true);
$$;
revoke execute on function core.module_switched_on(text, boolean) from public, anon;
grant execute on function core.module_switched_on(text, boolean) to authenticated, service_role;

create or replace function core.licensed_business_ids(p_key text)
returns setof uuid
language sql
stable
security definer
set search_path = core
as $$
  select l.business_id from core.licenses l
  where l.module_key = p_key
    and (select core.module_switched_on(p_key, false))
    and (l.status = 'active' or (l.status = 'grace' and (l.grace_ends_at is null or l.grace_ends_at > now())))
    and l.business_id in (select core.user_business_ids())
    and (core.has_module_access(l.business_id, p_key) or core.has_module_write_permission(l.business_id, p_key));
$$;

create or replace function core.write_licensed_business_ids(p_key text)
returns setof uuid
language sql
stable
security definer
set search_path = core
as $$
  select l.business_id from core.licenses l
  where l.module_key = p_key
    and (select core.module_switched_on(p_key, true))
    and l.status = 'active'
    and l.business_id in (select core.user_business_ids())
    and core.has_module_write_permission(l.business_id, p_key);
$$;

create or replace function core.handoff_business_ids(p_module text, p_permission text, p_write boolean)
returns setof uuid
language sql
stable
security definer
set search_path = core
as $$
  select l.business_id from core.licenses l
  where l.module_key = p_module
    and (select core.module_switched_on(p_module, p_write))
    and (l.status = 'active'
      or (not p_write and l.status = 'grace' and (l.grace_ends_at is null or l.grace_ends_at > now())))
    and l.business_id in (select core.user_business_ids())
    and core.has_business_permission(l.business_id, p_permission);
$$;

create or replace function discovery.writable_business_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select l.business_id from core.licenses l
  where l.module_key = 'discovery'
    and (select core.module_switched_on('discovery', true))
    and l.status = 'active'
    and l.business_id in (select core.user_business_ids())
    and core.has_business_permission(l.business_id, 'discovery.manage');
$$;
