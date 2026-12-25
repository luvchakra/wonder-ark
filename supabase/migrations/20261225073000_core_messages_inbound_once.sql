-- ARK-38 (F-11, S-3): an emailed reply to a Service job that is delivered twice is stored
-- once.
--
-- The email provider may hand the same reply to /api/webhooks/email-inbound more than once.
-- An inbound message now carries a key in provider_message_id: the email's own Message-ID
-- when the provider passes it on, otherwise a hash of the sender, the text and the day (the
-- same key Discovery's replies already use, 20261112130000_discovery_messages_inbound_dedupe).
-- The second insert of the same key meets this index, and the ingest returns the stored row.
--
-- Per business, not per thread: the customer's latest job can change between two deliveries.
-- Every message that exists today has no key, so no existing row can violate the index.
alter table core.messages add column provider_message_id text;

create unique index messages_inbound_provider_message_id_key
  on core.messages (business_id, provider_message_id)
  where direction = 'inbound' and provider_message_id is not null;

-- One thread per record, which every reader already assumes (they read it with
-- maybeSingle(), an error when there are two). Two deliveries arriving at the same moment
-- could each create one.
create unique index threads_one_per_entity_key
  on core.threads (business_id, entity_type, entity_id);
