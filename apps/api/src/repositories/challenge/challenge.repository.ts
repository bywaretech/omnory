import type { Queryable } from '../../infra/database/database.ts';

export class ChallengeRepository {
  constructor(private readonly q: Queryable) {}

  async consume(digest: string, expiresAt: number): Promise<boolean> {
    const rows = await this.q.query(
      'INSERT INTO used_challenges (digest, expires_at) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING digest',
      [digest, expiresAt],
    );
    return rows.length > 0;
  }

  async purgeExpired(now: number): Promise<number> {
    return (
      await this.q.query('DELETE FROM used_challenges WHERE expires_at < $1 RETURNING digest', [
        now,
      ])
    ).length;
  }
}
