import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ApiClient,
  ct,
  databaseAvailable,
  type Harness,
  hex,
  newDevice,
  startHarness,
} from './harness.ts';

const available = await databaseAvailable();

describe.skipIf(!available)('pull pagination', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness();
  });
  afterAll(() => h?.close());

  it('caps each page by bytes so a vault of large envelopes cannot exhaust server memory', async () => {
    const client = new ApiClient(h);
    await client.login('pages@example.com');
    const device = await newDevice(h, client);
    const big = ct(1_900_000);
    for (let i = 1; i <= 6; i++)
      expect((await device.call('POST', '/ops', { ops: [{ key: hex(i), ct: big }] })).status).toBe(
        200,
      );
    const pages: number[] = [];
    let since = 0;
    for (;;) {
      const page = await device.call('GET', `/ops?since=${since}&limit=1000`);
      const ops = page.json['ops'] as { seq: number }[];
      pages.push(ops.length);
      if (ops.length) since = ops[ops.length - 1]!.seq;
      if (!page.json['more']) break;
    }
    expect(pages).toEqual([5, 1]);
    expect(pages.reduce((a, b) => a + b, 0)).toBe(6);
    expect((await device.call('GET', `/ops?since=${since}`)).json).toMatchObject({
      ops: [],
      more: false,
    });
  });
});
