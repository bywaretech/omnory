import type { Redis } from 'iovalkey';
import type { RateCounter } from '../../services/rate-limit/rate-limit.service.ts';
import { Breaker } from './breaker.ts';

export class ValkeyRateCounter implements RateCounter {
  private readonly breaker = new Breaker();

  constructor(
    private readonly client: Redis,
    private readonly prefix: string,
  ) {}

  hit(key: string, bucket: number, windowMs: number): Promise<number> {
    return this.breaker.run(() => this.increment(key, bucket, windowMs));
  }

  private async increment(key: string, bucket: number, windowMs: number): Promise<number> {
    const name = `${this.prefix}rate:${key}:${bucket}`;
    const replies = await this.client
      .multi()
      .incr(name)
      .pexpire(name, windowMs * 2)
      .exec();
    const [error, count] = replies?.[0] ?? [new Error('empty reply'), null];
    if (error || typeof count !== 'number') throw error ?? new Error('unexpected reply');
    return count;
  }

  async close(): Promise<void> {
    this.client.disconnect();
  }
}
