import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { solveChallenge } from '../../../packages/api-client/src/challenge.ts';
import { leadingZeroBits } from '../src/services/challenge/challenge.service.ts';
import { ApiClient, databaseAvailable, type Harness, startHarness } from './harness.ts';

const available = await databaseAvailable();

describe('proof of work', () => {
  it('counts leading zero bits', () => {
    expect(leadingZeroBits(new Uint8Array([0, 0x0f]))).toBe(12);
    expect(leadingZeroBits(new Uint8Array([0x80]))).toBe(0);
    expect(leadingZeroBits(new Uint8Array([0, 0]))).toBe(16);
  });
});

describe.skipIf(!available)('login challenge', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ OMNORY_POW_BITS: '10' });
  });
  afterAll(() => h?.close());

  it('requires a fresh, solved, single-use challenge before sending a code', async () => {
    const client = new ApiClient(h);
    const email = 'pow@example.com';
    expect((await client.call('POST', '/v1/auth/code', { email })).json['error']).toBe(
      'challenge_required',
    );
    const issued = (await client.call('GET', '/v1/auth/challenge')).json as {
      token: string;
      bits: number;
    };
    expect(issued.bits).toBe(10);
    const bad = await client.call('POST', '/v1/auth/code', {
      email,
      challenge: issued.token,
      nonce: 'abc',
    });
    expect(bad.json['error']).toBe('challenge_required');
    const tampered = `${issued.token.slice(0, -4)}0000`;
    const nonce = await solveChallenge(issued.token, issued.bits);
    expect(
      (await client.call('POST', '/v1/auth/code', { email, challenge: tampered, nonce })).json[
        'error'
      ],
    ).toBe('challenge_invalid');
    expect(
      (await client.call('POST', '/v1/auth/code', { email, challenge: issued.token, nonce }))
        .status,
    ).toBe(202);
    expect(
      (await client.call('POST', '/v1/auth/code', { email, challenge: issued.token, nonce })).json[
        'error'
      ],
    ).toBe('challenge_invalid');
    const late = (await client.call('GET', '/v1/auth/challenge')).json as {
      token: string;
      bits: number;
    };
    const lateNonce = await solveChallenge(late.token, late.bits);
    h.clock.now += 6 * 60_000;
    expect(
      (
        await client.call('POST', '/v1/auth/code', {
          email,
          challenge: late.token,
          nonce: lateNonce,
        })
      ).status,
    ).toBe(400);
  });
});
