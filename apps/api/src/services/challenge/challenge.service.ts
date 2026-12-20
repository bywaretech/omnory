import { createHash, randomBytes } from 'node:crypto';
import { readToken, sha256, signToken } from '../../core/crypto.ts';
import { badRequest } from '../../core/errors.ts';
import { CHALLENGE_TTL } from '../../domain/constants.ts';
import type { UnitOfWork } from '../../repositories/index.ts';

interface ChallengeClaims {
  bits: number;
  exp: number;
  salt: string;
}

const PURPOSE = 'pow';

export function leadingZeroBits(bytes: Uint8Array): number {
  let count = 0;
  for (const byte of bytes) {
    if (byte === 0) {
      count += 8;
      continue;
    }
    return count + Math.clz32(byte) - 24;
  }
  return count;
}

export class ChallengeService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly secret: Buffer,
    readonly bits: number,
  ) {}

  issue(now: number) {
    const expiresAt = now + CHALLENGE_TTL;
    const token = signToken(this.secret, PURPOSE, {
      bits: this.bits,
      exp: expiresAt,
      salt: randomBytes(16).toString('base64url'),
    } satisfies ChallengeClaims);
    return { token, bits: this.bits, expiresAt };
  }

  async verify(token: unknown, nonce: unknown, now: number): Promise<void> {
    if (this.bits === 0) return;
    if (typeof token !== 'string' || typeof nonce !== 'string' || !/^\d{1,16}$/.test(nonce))
      throw badRequest('challenge_required');
    const claims = readToken<ChallengeClaims>(this.secret, PURPOSE, token);
    if (!claims || claims.exp <= now || claims.bits < this.bits)
      throw badRequest('challenge_invalid');
    const digest = createHash('sha256').update(`${token}:${nonce}`).digest();
    if (leadingZeroBits(digest) < claims.bits) throw badRequest('challenge_invalid');
    if (!(await this.uow.repos.challenges.consume(sha256(token), claims.exp)))
      throw badRequest('challenge_invalid');
  }
}
