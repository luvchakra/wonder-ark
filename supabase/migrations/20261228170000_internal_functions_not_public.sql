-- ARK-05: functions that only our own triggers use can no longer be run by every database login.
--
-- Postgres lets every login run a new function unless told otherwise. These run with the owner's
-- rights, so only our own triggers should reach them.
--
-- Nothing in the app calls them. A trigger checks this right only when it is created, not when it
-- fires, and the enforce_* helpers are called only from trigger functions that run as their owner.
do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure
    from pg_proc p
    where p.pronamespace::regnamespace::text in ('core', 'discovery', 'inventory', 'fsm', 'crm', 'gst', 'platform')
      and p.prosecdef
      and (
        p.prorettype = 'trigger'::regtype
        or (p.prorettype = 'void'::regtype and p.proname ~ '^enforce_.*_business_id$')
      )
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;

-- From here on a new function is closed to every login until a migration opens it by name. It has to
-- be set for all schemas at once: Postgres ignores this revoke when it names one schema.
--
-- What a new migration grants, with "grant execute on function ... to ...":
--   * authenticated: anything a signed-in user calls, and any helper used in a policy, view, column
--     default or check, or called by a function that runs with the caller's rights;
--   * anon: only what must work before sign-in, together with usage on the schema;
--   * service_role: anything the server calls in gst or platform. In core, discovery, inventory, fsm
--     and crm it already gets this by default;
--   * nobody: trigger functions, and helpers called only by functions with the owner's rights.
-- The same goes for the functions of an extension that a later migration adds.
-- A function that is dropped and made again needs its grants again. "create or replace" keeps them.
alter default privileges revoke execute on functions from public;
