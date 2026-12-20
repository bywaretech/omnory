-- Attachments sent in parts. The blobs row stays pending (and reserves quota) until completion.
CREATE TABLE blob_uploads (
  id uuid PRIMARY KEY,
  vault_id uuid NOT NULL,
  key text NOT NULL,
  device_id uuid NOT NULL,
  store_id text NOT NULL,
  size bigint NOT NULL,
  part_size integer NOT NULL,
  updated_at bigint NOT NULL,
  UNIQUE (vault_id, key),
  FOREIGN KEY (vault_id, key) REFERENCES blobs (vault_id, key) ON DELETE CASCADE
);

-- A part number is bound to one hash for the whole upload, so concurrent or repeated writes of it
-- can only carry the same bytes. etag stays null until the store has them.
CREATE TABLE blob_upload_parts (
  upload_id uuid NOT NULL REFERENCES blob_uploads (id) ON DELETE CASCADE,
  part integer NOT NULL,
  sha256 text NOT NULL,
  etag text,
  PRIMARY KEY (upload_id, part)
);
