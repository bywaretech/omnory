import { createHash } from 'node:crypto';
import { AppError } from '../../core/errors.ts';
import type { UnitOfWork } from '../../repositories/index.ts';

export interface RateCounter {
  hit(key: string, bucket: number, windowMs: number): Promise<number>;
}

export class RateLimitService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly multiplier = 1,
    private readonly counter: RateCounter | null = null,
    private readonly onFallback: () => void = () => undefined,
  ) {}

  /** Brute-force protection: counted in Postgres, so it survives restarts. */
  async consume(key: string, max: number, windowMs: number, now: number): Promise<void> {
    const bucket = Math.floor(now / windowMs);
    const count = await this.uow.repos.rateLimits.hit(digest(key), bucket);
    this.enforce(count, max, bucket, windowMs, now);
  }

  /** High-volume traffic limits: counted in Valkey when configured, else in Postgres. */
  async throttle(key: string, max: number, windowMs: number, now: number): Promise<void> {
    if (!this.counter) return this.consume(key, max, windowMs, now);
    const bucket = Math.floor(now / windowMs);
    let count: number;
    try {
      count = await this.counter.hit(digest(key), bucket, windowMs);
    } catch {
      this.onFallback();
      return this.consume(key, max, windowMs, now);
    }
    this.enforce(count, max, bucket, windowMs, now);
  }

  private enforce(count: number, max: number, bucket: number, windowMs: number, now: number) {
    if (count > max * this.multiplier)
      throw new AppError(429, 'rate_limited', {
        retryAfter: Math.ceil(((bucket + 1) * windowMs - now) / 1000),
      });
  }
}

function digest(key: string): string {
  return createHash('sha256').update(key).digest('base64url');
}
