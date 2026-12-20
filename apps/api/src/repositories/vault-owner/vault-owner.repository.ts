import type { Queryable } from '../../infra/database/database.ts';

export class VaultOwnerRepository {
  constructor(private readonly q: Queryable) {}

  async accountIds(vaultId: string): Promise<string[]> {
    return (
      await this.q.query<{ account_id: string }>(
        'SELECT account_id FROM vault_owners WHERE vault_id = $1',
        [vaultId],
      )
    ).map((r) => r.account_id);
  }

  async listVaultIds(accountId: string): Promise<string[]> {
    const rows = await this.q.query<{ vault_id: string }>(
      'SELECT vault_id FROM vault_owners WHERE account_id = $1 ORDER BY created_at',
      [accountId],
    );
    return rows.map((r) => r.vault_id);
  }

  async count(accountId: string): Promise<number> {
    return (
      (
        await this.q.one<{ n: number }>(
          'SELECT count(*) AS n FROM vault_owners WHERE account_id = $1',
          [accountId],
        )
      )?.n ?? 0
    );
  }

  async add(vaultId: string, accountId: string, now: number): Promise<void> {
    await this.q.query(
      'INSERT INTO vault_owners (vault_id, account_id, created_at) VALUES ($1, $2, $3)',
      [vaultId, accountId, now],
    );
  }

  async remove(vaultId: string, accountId: string): Promise<boolean> {
    const rows = await this.q.query(
      'DELETE FROM vault_owners WHERE vault_id = $1 AND account_id = $2 RETURNING vault_id',
      [vaultId, accountId],
    );
    return rows.length > 0;
  }
}
