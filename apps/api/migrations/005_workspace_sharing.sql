CREATE TABLE workspace_shares (
  id uuid PRIMARY KEY,
  vault_id uuid NOT NULL REFERENCES vaults(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  target_email text,
  role text NOT NULL CHECK (role IN ('viewer', 'editor')),
  proof_hash text NOT NULL,
  salt text NOT NULL,
  wrapped_key text NOT NULL,
  expires_at bigint NOT NULL,
  created_at bigint NOT NULL,
  revoked boolean NOT NULL DEFAULT false
);
CREATE INDEX workspace_shares_owner ON workspace_shares(owner_id);
CREATE INDEX workspace_shares_email ON workspace_shares(target_email);
CREATE TABLE workspace_members (
  share_id uuid NOT NULL REFERENCES workspace_shares(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  joined_at bigint NOT NULL,
  revoked boolean NOT NULL DEFAULT false,
  PRIMARY KEY (share_id, account_id)
);
ALTER TABLE devices ADD COLUMN share_id uuid REFERENCES workspace_shares(id) ON DELETE CASCADE;
ALTER TABLE devices ADD COLUMN account_id uuid REFERENCES accounts(id) ON DELETE CASCADE;
CREATE INDEX devices_share ON devices(share_id);
