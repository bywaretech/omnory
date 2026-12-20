import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LiveChannel, liveUrl, type LiveSocket } from './live';

class FakeSocket implements LiveSocket {
  readyState = 0;
  sent: string[] = [];
  closed: [number | undefined, string | undefined][] = [];
  onopen: LiveSocket['onopen'] = null;
  onmessage: LiveSocket['onmessage'] = null;
  onclose: LiveSocket['onclose'] = null;
  onerror: LiveSocket['onerror'] = null;
  send(data: string) {
    this.sent.push(data);
  }
  close(code?: number, reason?: string) {
    this.closed.push([code, reason]);
    this.readyState = 3;
    this.onclose?.({ code: code ?? 1005 });
  }
  open() {
    this.readyState = 1;
    this.onopen?.({});
  }
  emit(data: unknown) {
    this.onmessage?.({ data: typeof data === 'string' ? data : JSON.stringify(data) });
  }
  drop(code: number) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
}

describe('live channel', () => {
  const sockets: FakeSocket[] = [];
  let changes = 0;
  const status: boolean[] = [];
  const credentials = vi.fn(async (force: boolean) => ({
    token: force ? 'fresh' : 'cached',
    entitlement: 'ent',
  }));
  const make = () =>
    new LiveChannel({
      url: 'wss://x/live',
      credentials,
      onChange: () => (changes += 1),
      onStatus: (connected) => status.push(connected),
      open: () => {
        const socket = new FakeSocket();
        sockets.push(socket);
        return socket;
      },
      random: () => 1,
      silenceMs: 1000,
    });

  beforeEach(() => {
    vi.useFakeTimers();
    sockets.length = 0;
    changes = 0;
    status.length = 0;
    credentials.mockClear();
  });
  afterEach(() => vi.useRealTimers());

  it('authenticates after opening and syncs on ready and on every notification', async () => {
    const channel = make();
    channel.start();
    sockets[0]!.open();
    await vi.advanceTimersByTimeAsync(0);
    expect(JSON.parse(sockets[0]!.sent[0]!)).toEqual({
      type: 'auth',
      token: 'cached',
      entitlement: 'ent',
    });
    expect(channel.connected).toBe(false);
    sockets[0]!.emit({ type: 'ready' });
    expect(channel.connected).toBe(true);
    expect(changes).toBe(1);
    sockets[0]!.emit({ type: 'ops', cursor: 5 });
    sockets[0]!.emit({ type: 'hb' });
    sockets[0]!.emit('garbage');
    expect(changes).toBe(2);
    expect(status).toEqual([true]);
    channel.stop();
    expect(channel.connected).toBe(false);
  });

  it('reconnects with backoff, refreshes credentials after an authorization failure and gives up on stop', async () => {
    const channel = make();
    channel.start();
    sockets[0]!.open();
    await vi.advanceTimersByTimeAsync(0);
    sockets[0]!.emit({ type: 'ready' });
    sockets[0]!.drop(4401);
    expect(channel.connected).toBe(false);
    await vi.advanceTimersByTimeAsync(4_999);
    expect(sockets).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2);
    expect(sockets).toHaveLength(2);
    sockets[1]!.open();
    await vi.advanceTimersByTimeAsync(0);
    expect(JSON.parse(sockets[1]!.sent[0]!).token).toBe('fresh');
    sockets[1]!.drop(1006);
    await vi.advanceTimersByTimeAsync(2_001);
    expect(sockets).toHaveLength(3);
    channel.stop();
    sockets[2]!.drop(1006);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sockets).toHaveLength(3);
  });

  it('drops a connection that goes silent', async () => {
    const channel = make();
    channel.start();
    sockets[0]!.open();
    await vi.advanceTimersByTimeAsync(1_001);
    expect(sockets[0]!.closed[0]).toEqual([4000, 'silent']);
    channel.stop();
  });

  it('builds the websocket address from the API base', () => {
    expect(liveUrl('https://app.test/api/', 'v1')).toBe('wss://app.test/api/v1/vaults/v1/live');
    expect(liveUrl('http://127.0.0.1:8787', 'v1')).toBe('ws://127.0.0.1:8787/v1/vaults/v1/live');
  });
});
