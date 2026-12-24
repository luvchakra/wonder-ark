-- PLATFORM-P1-15.1: two differences that change nothing for the app no longer raise a
-- critical alert. Both were found on the live database on 2026-12-24.
--
--   * Comments inside a function. Twenty functions had been applied without them, and
--     otherwise matched the migrations exactly.
--   * Read-only policies for the `wonderapps_dashboard` login, which counts usage across the
--     owner's apps and is set up outside this repository. A policy that lets it write, or
--     that names any other role as well, is still reported.
create or replace function platform.schema_snapshot()
returns jsonb
language sql
stable
set search_path = pg_catalog
as $$
  with ours as (
    select oid, nspname from pg_namespace
    where nspname in ('core', 'discovery', 'inventory', 'fsm', 'crm', 'gst', 'platform')
  ),
  rels as (
    select c.oid, c.relname, c.relkind, c.relrowsecurity, c.relforcerowsecurity, c.reloptions, n.nspname
    from pg_class c join ours n on n.oid = c.relnamespace
    where c.relkind in ('r', 'p', 'v', 'm')
  ),
  objects(name, definition) as (
    -- Tables and views: columns, their types and nullability, and whether RLS is on.
    select
      case when r.relkind in ('v', 'm') then 'view ' else 'table ' end || r.nspname || '.' || r.relname,
      r.relrowsecurity::text || r.relforcerowsecurity::text
        || coalesce((select string_agg(o, ',' order by o) from unnest(r.reloptions) o), '')
        || (select string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull, ',' order by a.attname)
            from pg_attribute a where a.attrelid = r.oid and a.attnum > 0 and not a.attisdropped)
    from rels r
    union all
    -- Who may do what. A policy without its grant, or a revoke that never ran, shows here.
    select 'access to ' || r.nspname || '.' || r.relname,
      (select string_agg(g.role || ':' || p.priv || ':' || has_any_column_privilege(g.role, r.oid, p.priv), ',' order by g.role, p.priv)
       from unnest(array['anon', 'authenticated']) g(role), unnest(array['SELECT', 'INSERT', 'UPDATE']) p(priv))
      || (select string_agg(g.role || ':DELETE:' || has_table_privilege(g.role, r.oid, 'DELETE'), ',' order by g.role)
          from unnest(array['anon', 'authenticated']) g(role))
    from rels r
    union all
    select 'constraint ' || con.conname || ' on ' || r.nspname || '.' || r.relname, pg_get_constraintdef(con.oid)
    from pg_constraint con join rels r on r.oid = con.conrelid
    where con.contype in ('c', 'f', 'p', 'u', 'x')
    union all
    select 'index ' || i.relname || ' on ' || r.nspname || '.' || r.relname, x.indisunique::text
    from pg_index x join rels r on r.oid = x.indrelid join pg_class i on i.oid = x.indexrelid
    union all
    select 'policy "' || p.polname || '" on ' || r.nspname || '.' || r.relname,
      p.polcmd::text || p.polpermissive::text
        || (select string_agg(case when x = 0 then 'public' else pg_get_userbyid(x) end, ',' order by 1) from unnest(p.polroles) x)
        || coalesce(pg_get_expr(p.polqual, p.polrelid), '') || '/' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '')
    from pg_policy p join rels r on r.oid = p.polrelid
    where not (p.polcmd = 'r' and (select array_agg(pg_get_userbyid(x)) from unnest(p.polroles) x) = array['wonderapps_dashboard'::name])
    union all
    select 'trigger ' || t.tgname || ' on ' || r.nspname || '.' || r.relname, t.tgenabled::text || pg_get_triggerdef(t.oid)
    from pg_trigger t join rels r on r.oid = t.tgrelid
    where not t.tgisinternal
    union all
    select 'function ' || n.nspname || '.' || f.proname || '(' || pg_get_function_identity_arguments(f.oid) || ')',
      f.prosecdef::text || f.provolatile::text || pg_get_function_result(f.oid)
        || coalesce((select string_agg(c, ',' order by c) from unnest(f.proconfig) c), '')
        || has_function_privilege('anon', f.oid, 'EXECUTE')::text || has_function_privilege('authenticated', f.oid, 'EXECUTE')::text
        || regexp_replace(coalesce(f.prosrc, ''), '--[^\n]*', '', 'g')
    from pg_proc f join ours n on n.oid = f.pronamespace
    where f.prokind in ('f', 'p')
      and not exists (select 1 from pg_depend d where d.objid = f.oid and d.classid = 'pg_proc'::regclass and d.deptype = 'e')
  )
  select jsonb_object_agg(name, left(md5(regexp_replace(definition, '\s+', '', 'g')), 10)) from objects
$$;

revoke execute on function platform.schema_snapshot() from public, anon, authenticated;
grant execute on function platform.schema_snapshot() to service_role;
