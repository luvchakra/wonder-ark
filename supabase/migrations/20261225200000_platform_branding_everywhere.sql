-- BRAND-14: Platform admin -> Branding now sets the name, logo and colours of the whole
-- product, so the one branding row gains what that needs.
alter table platform.branding
  add column tagline text,
  add column meta_description text,
  add column company_name text,
  add column logo_dark_url text check (logo_dark_url is null or logo_dark_url ~ '^https?://');

-- The old default was a blue nothing used; the app's buttons are #0067D9. This is only the
-- default for a new row: a colour already saved is left for a platform admin to change.
alter table platform.branding alter column primary_color set default '#0067D9';

-- Uploaded logos and icons. Public to read: they show on the sign-in page and in link
-- previews. No write policy on purpose: only the server's service role writes here, after
-- checking that the person is a platform admin.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('platform-brand', 'platform-brand', true, 1048576, array['image/png'])
on conflict (id) do nothing;

-- Publishing changes the whole product, so it is audited like every other platform setting.
create function platform.log_branding_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Saving or discarding a draft changes nothing anybody sees.
  if (to_jsonb(old) - '{draft_data,draft_updated_by,draft_updated_at,updated_at,updated_by}'::text[])
     is distinct from
     (to_jsonb(new) - '{draft_data,draft_updated_by,draft_updated_at,updated_at,updated_by}'::text[]) then
    -- The app writes with the service role, so the person is the one recorded on the row.
    perform platform.write_platform_audit_log(coalesce(auth.uid(), new.updated_by), 'updated', 'branding', null, 'high', null,
      to_jsonb(old) - 'draft_data', to_jsonb(new) - 'draft_data');
  end if;
  return new;
end;
$$;

revoke execute on function platform.log_branding_audit() from public, anon, authenticated;

create trigger branding_audit
  after update on platform.branding
  for each row execute function platform.log_branding_audit();
