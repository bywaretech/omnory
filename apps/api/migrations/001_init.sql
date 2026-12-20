-- Control plane: identity, plans, billing. Never stores vault keys or content.
CREATE TABLE accounts (
  id uuid PRIMARY KEY,
  email text NOT NULL UNIQUE,
  created_at bigint NOT NULL
);

CREATE TABLE login_codes (
  id uuid PRIMARY KEY,
  email text NOT NULL,
  code_hash text NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  created_at bigint NOT NULL,
  expires_at bigint NOT NULL
);
CREATE INDEX login_codes_email ON login_codes (email, created_at DESC);

CREATE TABLE sessions (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  token_hash text NOT NULL,
  label text NOT NULL,
  created_at bigint NOT NULL,
  last_used_at bigint NOT NULL,
  expires_at bigint NOT NULL
);
CREATE INDEX sessions_account ON sessions (account_id);

CREATE TABLE subscriptions (
  account_id uuid PRIMARY KEY REFERENCES accounts (id) ON DELETE CASCADE,
  provider text NOT NULL,
  customer_id text NOT NULL,
  subscription_id text,
  plan_id text NOT NULL,
  status text NOT NULL,
  current_period_end bigint,
  past_due_since bigint,
  updated_at bigint NOT NULL,
  UNIQUE (provider, customer_id)
);

CREATE TABLE billing_events (
  provider text NOT NULL,
  event_id text NOT NULL,
  type text NOT NULL,
  account_id uuid REFERENCES accounts (id) ON DELETE SET NULL,
  received_at bigint NOT NULL,
  PRIMARY KEY (provider, event_id)
);

CREATE TABLE vault_owners (
  vault_id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  created_at bigint NOT NULL
);
CREATE INDEX vault_owners_account ON vault_owners (account_id);

-- Data plane: opaque encrypted envelopes and blobs. Trusts only signed entitlements.
CREATE TABLE vaults (
  id uuid PRIMARY KEY,
  created_at bigint NOT NULL,
  limits jsonb NOT NULL,
  op_bytes bigint NOT NULL DEFAULT 0,
  blob_bytes bigint NOT NULL DEFAULT 0
);

CREATE TABLE devices (
  id uuid PRIMARY KEY,
  vault_id uuid NOT NULL REFERENCES vaults (id) ON DELETE CASCADE,
  token_hash text NOT NULL,
  name text NOT NULL,
  created_at bigint NOT NULL,
  last_seen bigint NOT NULL,
  revoked boolean NOT NULL DEFAULT false
);
CREATE INDEX devices_vault ON devices (vault_id);

CREATE TABLE invites (
  id uuid PRIMARY KEY,
  vault_id uuid NOT NULL REFERENCES vaults (id) ON DELETE CASCADE,
  secret_hash text NOT NULL,
  expires_at bigint NOT NULL
);

CREATE TABLE ops (
  seq bigserial PRIMARY KEY,
  vault_id uuid NOT NULL REFERENCES vaults (id) ON DELETE CASCADE,
  key text NOT NULL,
  ct text NOT NULL,
  device_id uuid NOT NULL,
  UNIQUE (vault_id, key)
);
CREATE INDEX ops_by_vault ON ops (vault_id, seq);

CREATE TABLE blobs (
  vault_id uuid NOT NULL REFERENCES vaults (id) ON DELETE CASCADE,
  key text NOT NULL,
  size bigint NOT NULL,
  created_at bigint NOT NULL,
  orphaned_at bigint,
  pending boolean NOT NULL DEFAULT false,
  PRIMARY KEY (vault_id, key)
);
CREATE INDEX blobs_orphaned ON blobs (orphaned_at) WHERE orphaned_at IS NOT NULL;

CREATE TABLE object_deletions (
  object_key text PRIMARY KEY,
  queued_at bigint NOT NULL
);

-- Shared infrastructure.
CREATE TABLE rate_limits (
  key text NOT NULL,
  bucket bigint NOT NULL,
  count integer NOT NULL,
  PRIMARY KEY (key, bucket)
);
