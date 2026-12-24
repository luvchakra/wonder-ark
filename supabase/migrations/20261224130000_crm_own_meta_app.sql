-- CRM-META-APP-01: each business receives WhatsApp, Instagram and Messenger messages through
-- its own Meta app, so the App Secret that proves a delivery came from Meta belongs to the
-- connected account, not to the whole platform. Encrypted by the application, like the access
-- token beside it (core crypto/api-key.ts).
--
-- `has_app_secret` lets a page say whether an account can receive messages without ever
-- reading the secret.
--
-- Additive only: existing rows keep working through the platform-wide secret, when one is
-- set. Both tables' policies are unchanged (tenant AND licensed, writes also need
-- channel_connections.manage), and so are their table-level grants, which cover new columns.

alter table crm.channel_connection
  add column app_secret_encrypted text,
  add column has_app_secret boolean generated always as (app_secret_encrypted is not null) stored;

alter table crm.channel_accounts
  add column app_secret_encrypted text,
  add column has_app_secret boolean generated always as (app_secret_encrypted is not null) stored;
