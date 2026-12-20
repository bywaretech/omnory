import type { Queryable } from '../../infra/database/database.ts';

export class RateLimitRepository {
  constructor(private readonly q: Queryable) {}

  async hit(key: string, bucket: number): Promise<number> {
    const row = await this.q.one<{ count: number }>(
      `INSERT INTO rate_limits (key, bucket, count) VALUES ($1, $2, 1)
       ON CONFLICT (key, bucket) DO UPDATE SET count = rate_limits.count + 1
       RETURNING count`,
      [key.slice(0, 200), bucket],
    );
    return row?.count ?? 0;
  }

  async purgeBefore(bucketBefore: number): Promise<number> {
    return (
      await this.q.query('DELETE FROM rate_limits WHERE bucket < $1 RETURNING key', [bucketBefore])
    ).length;
  }
}
