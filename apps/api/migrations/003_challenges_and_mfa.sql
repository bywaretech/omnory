-- Proof-of-work challenges are single use.
CREATE TABLE used_challenges (
  digest text PRIMARY KEY,
  expires_at bigint NOT NULL
);

-- Optional second factor (TOTP). Secrets are encrypted with a key derived from OMNORY_SECRET.
ALTER TABLE accounts
  ADD COLUMN totp_secret text,
  ADD COLUMN totp_pending text,
  ADD COLUMN totp_enabled_at bigint,
  ADD COLUMN totp_last_step bigint;

CREATE TABLE recovery_codes (
  account_id uuid NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  code_hash text NOT NULL,
  used_at bigint,
  PRIMARY KEY (account_id, code_hash)
);
