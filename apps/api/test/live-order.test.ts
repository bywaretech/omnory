import { describe, expect, it } from 'vitest';
import { type LiveBridge, LiveHub } from '../src/services/live/live.hub.ts';

const VAULT = '00000000-0000-4000-8000-000000000001';

function pooled(failing = new Set<number>()): LiveBridge {
  let handler: (payload: string) => void = () => undefined;
  let sent = 0;
  return {
    maxBytes: 7_500,
    publish: (payload) => {
      const index = sent++;
      return new Promise((resolve, reject) =>
        setTimeout(
          () => {
            if (failing.has(index)) return reject(new Error('offline'));
            handler(payload);
            resolve();
          },
          index === 0 ? 20 : 1,
        ),
      );
    },
    onMessage: (next) => (handler = next),
    close: async () => undefined,
  };
}

async function relay(bridge: LiveBridge) {
  const hub = new LiveHub(bridge);
  const received: string[] = [];
  hub.subscribe(VAULT, (event) => {
    if (event.kind === 'peer') received.push(String(event.message['ct']));
  });
  for (const ct of ['first', 'second', 'third']) hub.peer(VAULT, { type: 'relay', from: 'a', ct });
  await new Promise((resolve) => setTimeout(resolve, 100));
  return received;
}

describe('live relay order', () => {
  it('delivers in the order sent even when the database finishes out of order', async () => {
    expect(await relay(pooled())).toEqual(['first', 'second', 'third']);
  });

  it('keeps the order when one notification fails', async () => {
    expect(await relay(pooled(new Set([0])))).toEqual(['first', 'second', 'third']);
  });
});
