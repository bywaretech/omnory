import type { Queryable } from '../../infra/database/database.ts';
export interface ShareRow {
  id: string;
  vault_id: string;
  owner_id: string;
  target_email: string | null;
  role: 'viewer' | 'editor';
  proof_hash: string;
  salt: string;
  wrapped_key: string;
  expires_at: number;
  created_at: number;
  revoked: boolean;
}
export class ShareRepository {
  constructor(private readonly q: Queryable) {}
  find(id: string, lock = false): Promise<ShareRow | null> {
    return this.q.one(`SELECT * FROM workspace_shares WHERE id=$1${lock ? ' FOR UPDATE' : ''}`, [
      id,
    ]);
  }
  async create(s: ShareRow) {
    await this.q.query(
      'INSERT INTO workspace_shares(id,vault_id,owner_id,target_email,role,proof_hash,salt,wrapped_key,expires_at,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
      [
        s.id,
        s.vault_id,
        s.owner_id,
        s.target_email,
        s.role,
        s.proof_hash,
        s.salt,
        s.wrapped_key,
        s.expires_at,
        s.created_at,
      ],
    );
  }
  accountExport(account: string, email: string) {
    return this.q.query(
      'SELECT s.id,s.vault_id AS "vaultId",s.target_email AS "recipientEmail",s.role,s.expires_at AS "expiresAt",s.created_at AS "createdAt",s.revoked,(s.owner_id=$1) AS owned FROM workspace_shares s WHERE s.owner_id=$1 OR s.target_email=$2 OR EXISTS (SELECT 1 FROM workspace_members m WHERE m.share_id=s.id AND m.account_id=$1) ORDER BY s.created_at',
      [account, email],
    );
  }
  async count(vault: string) {
    return (await this.q.one<{ n: number }>(
      'SELECT count(*) AS n FROM workspace_shares WHERE vault_id=$1 AND NOT revoked',
      [vault],
    ))!.n;
  }
  list(vault: string): Promise<ShareRow[]> {
    return this.q.query(
      'SELECT * FROM workspace_shares WHERE vault_id=$1 ORDER BY created_at DESC LIMIT 200',
      [vault],
    );
  }
  inbox(account: string, email: string, now: number): Promise<ShareRow[]> {
    return this.q.query(
      'SELECT DISTINCT s.* FROM workspace_shares s LEFT JOIN workspace_members m ON m.share_id=s.id WHERE NOT s.revoked AND s.expires_at>$3 AND s.owner_id<>$1 AND (s.target_email=$2 OR (m.account_id=$1 AND NOT m.revoked)) ORDER BY s.created_at DESC LIMIT 200',
      [account, email, now],
    );
  }
  members(share: string) {
    return this.q.query<{
      id: string;
      email: string;
      name: string;
      joinedAt: number;
      revoked: boolean;
    }>(
      'SELECT a.id,a.email,a.display_name AS name,m.joined_at AS "joinedAt",m.revoked FROM workspace_members m JOIN accounts a ON a.id=m.account_id WHERE m.share_id=$1 ORDER BY m.joined_at',
      [share],
    );
  }
  async blocked(share: string, account: string): Promise<boolean> {
    return Boolean(
      await this.q.one(
        'SELECT 1 FROM workspace_members WHERE share_id=$1 AND account_id=$2 AND revoked',
        [share, account],
      ),
    );
  }
  async join(share: string, account: string, now: number) {
    await this.q.query(
      'INSERT INTO workspace_members(share_id,account_id,joined_at) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
      [share, account, now],
    );
  }
  async member(share: string, account: string): Promise<boolean> {
    return Boolean(
      await this.q.one(
        'SELECT 1 FROM workspace_members WHERE share_id=$1 AND account_id=$2 AND NOT revoked',
        [share, account],
      ),
    );
  }
  forAccount(vault: string, account: string, now: number): Promise<ShareRow | null> {
    return this.q.one(
      "SELECT s.* FROM workspace_shares s JOIN workspace_members m ON m.share_id=s.id WHERE s.vault_id=$1 AND m.account_id=$2 AND NOT m.revoked AND NOT s.revoked AND s.expires_at>$3 ORDER BY (s.role='editor') DESC LIMIT 1",
      [vault, account, now],
    );
  }
  async revoke(id: string) {
    await this.q.query('UPDATE workspace_shares SET revoked=true WHERE id=$1', [id]);
    await this.q.query('UPDATE devices SET revoked=true WHERE share_id=$1', [id]);
  }
  async removeMember(share: string, account: string) {
    await this.q.query(
      'UPDATE workspace_members SET revoked=true WHERE share_id=$1 AND account_id=$2',
      [share, account],
    );
    await this.q.query('UPDATE devices SET revoked=true WHERE share_id=$1 AND account_id=$2', [
      share,
      account,
    ]);
  }
  async bindDevice(device: string, share: string, account: string | null) {
    await this.q.query('UPDATE devices SET share_id=$2,account_id=$3 WHERE id=$1', [
      device,
      share,
      account,
    ]);
  }
  device(
    id: string,
  ): Promise<{ share_id: string | null; account_id: string | null; vault_id: string } | null> {
    return this.q.one('SELECT share_id,account_id,vault_id FROM devices WHERE id=$1', [id]);
  }
}
