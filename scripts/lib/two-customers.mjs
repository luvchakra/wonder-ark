/**
 * Two customers with one row each in every table that belongs to a customer, built from the
 * database's own catalogue, for tests that attack every table (ARK-33, ARK-35). A new table
 * gets its rows without anyone adding it here.
 *
 * After seedTwoCustomers(psql): attack.tenant holds the two customers ("alice" and "bob"),
 * attack.row_of where each one's row is, attack.links every single-column foreign key
 * between two customer tables, and attack.try(user, sql) runs a write as a signed-in user,
 * undoes it and says how it ended.
 */
export const ALICE = "11111111-1111-1111-1111-111111111111";
export const BOB = "22222222-2222-2222-2222-222222222222";

const HARNESS = `
create schema attack;
create table attack.tenant (who text primary key, user_id uuid, business_id uuid, workspace_id uuid);
-- Rows are found again by position (ctid): a few tables have no id column.
create table attack.row_of (who text, tbl regclass, id uuid, at tid, primary key (who, tbl));

create view attack.links as
select c.oid as con, c.conrelid::regclass as child, a.attname::text as col, c.confrelid::regclass as parent, pa.attname::text as parent_col
from pg_constraint c
join lateral generate_subscripts(c.conkey, 1) i on true
join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[i]
join pg_attribute pa on pa.attrelid = c.confrelid and pa.attnum = c.confkey[i]
join pg_class pc on pc.oid = c.confrelid
where c.contype = 'f' and a.attname not in ('business_id', 'workspace_id')
  -- A key of several columns carries the tenant (or a parent that does), so it proves whose record it is.
  and array_length(c.conkey, 1) = 1 and pa.attname = 'id'
  and pc.relnamespace::regnamespace::text in ('core', 'discovery', 'inventory', 'fsm', 'crm', 'gst')
  and exists (select 1 from pg_attribute t where t.attrelid = c.confrelid and t.attname in ('business_id', 'workspace_id') and not t.attisdropped)
  and exists (select 1 from pg_attribute t where t.attrelid = c.conrelid and t.attname in ('business_id', 'workspace_id') and not t.attisdropped);

-- A value the column's type and its own CHECK constraints accept.
create function attack.plain_value(p_table regclass, p_col text, p_type text) returns text language plpgsql as $$
declare v text; v_def text;
begin
  select pg_get_constraintdef(c.oid) into v_def
  from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
  where c.conrelid = p_table and c.contype = 'c' and a.attname = p_col and array_length(c.conkey, 1) = 1
    and pg_get_constraintdef(c.oid) ~ 'ARRAY\\['
  limit 1;
  v := substring(v_def from 'ARRAY\\[''([^'']*)''');
  if v is not null and p_type not like '%[]' then return v; end if;
  select e.enumlabel into v from pg_enum e where e.enumtypid = to_regtype(p_type) order by e.enumsortorder limit 1;
  if v is not null then return v; end if;
  return case
    when p_type = 'uuid' then gen_random_uuid()::text
    when p_type in ('text', 'character varying') then case
      when p_col ~ 'email' then 'x' || md5(random()::text) || '@example.com'
      when p_col ~ 'period' then '2026-12'
      when p_col ~ 'country' then 'IN'
      when p_col ~ 'currency' then 'INR'
      else md5(random()::text) || md5(random()::text) end
    when p_type = 'boolean' then 'false'
    when p_type ~ '^(integer|bigint|smallint|numeric|double|real)' then '1'
    when p_type = 'date' then current_date::text
    when p_type ~ '^timestamp' then now()::text
    when p_type ~ '^time' then '10:00'
    when p_type = 'jsonb' then '{}'
    when p_type = 'inet' then '127.0.0.1'
    when p_type like '%[]' then '{}'
    else null end;
end $$;

-- One row of p_table for a customer, building the rows it needs first.
create function attack.build(p_who text, p_table regclass) returns uuid language plpgsql as $$
declare
  v_id uuid; v_at tid; t attack.tenant; c record; v text; cols text[] := '{}'; vals text[] := '{}'; v_parent regclass;
begin
  select id into v_id from attack.row_of where who = p_who and tbl = p_table;
  if found then return v_id; end if;
  select * into t from attack.tenant where who = p_who;
  perform set_config('request.jwt.claim.sub', t.user_id::text, true); -- columns that default to auth.uid()
  -- Some rows come with the business itself (its owner's membership, its settings).
  execute format('select (to_jsonb(r) ->> ''id'')::uuid, ctid from %s r where coalesce(to_jsonb(r) ->> ''business_id'', to_jsonb(r) ->> ''workspace_id'') in (%L, %L) limit 1', p_table, t.business_id, t.workspace_id) into v_id, v_at;
  if v_at is not null then
    insert into attack.row_of values (p_who, p_table, v_id, v_at);
    return v_id;
  end if;
  v_id := gen_random_uuid();
  insert into attack.row_of values (p_who, p_table, v_id);
  for c in
    select a.attname::text as name, format_type(a.atttypid, a.atttypmod) as type, a.attnotnull, a.atthasdef,
      (select con.confrelid::regclass from pg_constraint con where con.conrelid = p_table and con.contype = 'f' and a.attnum = any (con.conkey)
         and exists (select 1 from attack.links l where l.con = con.oid and l.col = a.attname) limit 1) as parent
    from pg_attribute a where a.attrelid = p_table and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
  loop
    if c.name = 'id' then v := v_id::text;
    elsif c.name = 'business_id' then v := t.business_id::text;
    elsif c.name = 'workspace_id' then v := t.workspace_id::text;
    elsif c.name in ('created_by', 'user_id') then v := t.user_id::text;
    elsif c.parent is not null and c.attnotnull and c.parent <> p_table then v := attack.build(p_who, c.parent)::text;
    elsif c.attnotnull and not c.atthasdef then v := attack.plain_value(p_table, c.name, regexp_replace(c.type, '\\(.*\\)', ''));
    else continue;
    end if;
    cols := cols || quote_ident(c.name); vals := vals || quote_nullable(v);
  end loop;
  loop
    begin
      execute format('insert into %s (%s) values (%s) returning ctid', p_table, array_to_string(cols, ','), array_to_string(vals, ',')) into v_at;
      update attack.row_of set at = v_at where who = p_who and tbl = p_table;
      return v_id;
    exception
      -- Rules that tie several columns together say nothing about whose record is linked.
      when check_violation then
        get stacked diagnostics v = constraint_name;
        execute format('alter table %s drop constraint %I', p_table, v);
      when others then
        raise exception 'could not build a row of % for %: %', p_table, p_who, sqlerrm;
    end;
  end loop;
end $$;

-- Runs a write as a signed-in user, undoes it, and says how it ended.
create function attack.try(p_user uuid, p_sql text) returns text language plpgsql as $$
declare v_rows int;
begin
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  begin
    set local role authenticated;
    execute p_sql;
    get diagnostics v_rows = row_count;
    raise exception using errcode = 'ZZ001', message = v_rows::text;
  exception
    when sqlstate 'ZZ001' then return case when sqlerrm = '0' then 'refused: no row' else 'written' end;
    when others then return sqlstate || ': ' || sqlerrm;
  end;
end $$;
`;

export function seedTwoCustomers(psql) {
  psql(`insert into auth.users (id, email) values ('${ALICE}', 'alice@example.com'), ('${BOB}', 'bob@example.com');`);
  psql(HARNESS);
  for (const [who, user] of [["alice", ALICE], ["bob", BOB]]) {
    psql(`
      set request.jwt.claim.sub = '${user}';
      with b as (
        insert into core.businesses (account_id, name) select account_id, '${who} co' from core.account_members where user_id = '${user}' returning id
      ) insert into attack.tenant (who, user_id, business_id) select '${who}', '${user}', id from b;
      insert into core.business_members (business_id, user_id, role) select business_id, user_id, 'owner' from attack.tenant where who = '${who}'
        on conflict do nothing;
      insert into core.licenses (account_id, business_id, module_key, status) select b.account_id, b.id, m, 'active'
        from attack.tenant join core.businesses b on b.id = business_id, unnest(array['discovery', 'inventory', 'fsm', 'crm', 'gst']) m where who = '${who}' on conflict do nothing;
      with p as (insert into discovery.products (business_id, name, description) select business_id, 'x', 'x' from attack.tenant where who = '${who}' returning id)
        insert into attack.row_of select '${who}', 'discovery.products'::regclass, id, null from p;
      update attack.tenant set workspace_id = (select w.id from discovery.workspaces w join attack.row_of r on r.id = w.product_id where r.who = '${who}')
        where who = '${who}';
      update attack.row_of r set at = (select ctid from discovery.products p where p.id = r.id) where who = '${who}';
    `);
  }
  // The rows are put straight in (no triggers); only the attack runs under the real rules.
  psql(`
    set session_replication_role = replica;
    select attack.build(who, child) from attack.tenant, (select distinct child from attack.links union select distinct parent from attack.links) x;
  `);
}

// A write that ends like this got past every rule about access: it was written, or it only
// clashed with the row it was copied from.
export const OWNERSHIP = `'(does not belong|must belong|another customer)'`;
export const reached = (column) => `(${column} = 'written' or (${column} ~ '^(23505|23514|23P01)' and ${column} !~ ${OWNERSHIP}))`;
