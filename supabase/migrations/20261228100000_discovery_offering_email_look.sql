-- DISC-CAMP-P0-03.5 -- an offering's own logo and colour for its campaign emails.
-- Adds two empty columns; nothing stored is changed. The logo is a picture in the existing
-- `business-logos` bucket, under the business's own folder, so its storage rules apply.
alter table discovery.products
  add column if not exists email_logo_url text,
  add column if not exists email_color text;

alter table discovery.products
  add constraint products_email_logo_url_length check (email_logo_url is null or char_length(email_logo_url) <= 500),
  add constraint products_email_color_hex check (email_color is null or email_color ~ '^#[0-9a-f]{6}$');

-- The preview shows the logo and colour. A different one means the offering's campaigns that
-- are not running were previewed with another look, as with the mailbox's From name
-- (20261112140000).
create function discovery.clear_outreach_preview_on_look_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.email_logo_url is distinct from old.email_logo_url or new.email_color is distinct from old.email_color then
    update discovery.outreach_campaigns
    set preview_confirmed_at = null, preview_confirmed_by = null
    where workspace_id in (select id from discovery.workspaces where product_id = new.id)
      and status in ('draft', 'paused') and preview_confirmed_at is not null;
  end if;
  return null;
end; $$;
revoke execute on function discovery.clear_outreach_preview_on_look_change() from public, anon, authenticated;

create trigger products_look_clears_preview
  after update of email_logo_url, email_color on discovery.products
  for each row execute function discovery.clear_outreach_preview_on_look_change();
