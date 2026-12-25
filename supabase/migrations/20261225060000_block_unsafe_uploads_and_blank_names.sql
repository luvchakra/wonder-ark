-- ARK-10 (E2E-DEF-010): a customer, supplier, lead or investor must have a name. The
-- screens and imports already ask for one; this stops a blank one arriving any other way
-- (the public API, or a direct request). Every kind of white space counts as blank.
alter table core.parties
  add constraint parties_name_not_blank check (name ~ '[^[:space:]]');

-- ARK-09: the shared attachments bucket takes only the sizes and types the app uploads, so
-- going round the app's own checks (packages/core/src/attachments/rules.ts, Discovery's
-- marketing assets and data room) gains nothing. The app's limit is 4 MB; this sits just
-- above it. Files already stored are not touched. A new type in the app must be added here.
update storage.buckets
set file_size_limit = 5242880,
    allowed_mime_types = array[
      'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/heic', 'image/heif', 'image/svg+xml',
      'video/mp4', 'video/quicktime', 'video/webm',
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'text/csv', 'application/vnd.ms-excel'
    ]
where id = 'attachments';
