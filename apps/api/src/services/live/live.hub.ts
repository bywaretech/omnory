export interface PeerMessage {
  type: 'relay' | 'join' | 'leave';
  from: string;
  [key: string]: unknown;
}

export type LiveEvent =
  | { kind: 'ops'; cursor: number; origin: string }
  | { kind: 'peer'; message: PeerMessage; to?: string }
  | { kind: 'who'; from: string }
  | { kind: 'revalidate' };

export type LiveListener = (event: LiveEvent) => void;

export interface LiveBridge {
  readonly maxBytes: number;
  publish(payload: string): Promise<void>;
  onMessage(handler: (payload: string) => void): void;
  close(): Promise<void>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export class LiveHub {
  private readonly listeners = new Map<string, Set<LiveListener>>();
  private readonly sending = new Map<string, Promise<void>>();

  constructor(private readonly bridge: LiveBridge | null = null) {
    bridge?.onMessage((payload) => this.receive(payload));
  }

  subscribe(vaultId: string, listener: LiveListener): () => void {
    const set = this.listeners.get(vaultId) ?? new Set<LiveListener>();
    set.add(listener);
    this.listeners.set(vaultId, set);
    return () => {
      set.delete(listener);
      if (set.size === 0 && this.listeners.get(vaultId) === set) this.listeners.delete(vaultId);
    };
  }

  get subscribers(): number {
    let total = 0;
    for (const set of this.listeners.values()) total += set.size;
    return total;
  }

  publish(vaultId: string, cursor: number, origin: string): void {
    this.emit(vaultId, { kind: 'ops', cursor, origin });
  }

  peer(vaultId: string, message: PeerMessage, to?: string): void {
    this.emit(vaultId, { kind: 'peer', message, ...(to ? { to } : {}) });
  }

  who(vaultId: string, from: string): void {
    this.emit(vaultId, { kind: 'who', from });
  }

  revalidate(vaultId: string): void {
    this.emit(vaultId, { kind: 'revalidate' });
  }

  async close(): Promise<void> {
    this.listeners.clear();
    await this.bridge?.close();
  }

  private emit(vaultId: string, event: LiveEvent): void {
    if (!this.bridge) return this.dispatch(vaultId, event);
    const bridge = this.bridge;
    const payload = this.pack(vaultId, event, bridge.maxBytes);
    const next = (this.sending.get(vaultId) ?? Promise.resolve())
      .then(() => (payload === null ? this.dispatch(vaultId, event) : bridge.publish(payload)))
      .catch(() => this.dispatch(vaultId, event))
      .finally(() => {
        if (this.sending.get(vaultId) === next) this.sending.delete(vaultId);
      });
    this.sending.set(vaultId, next);
  }

  private pack(vaultId: string, event: LiveEvent, limit: number): string | null {
    let payload = JSON.stringify({ v: vaultId, e: event });
    if (payload.length > limit && event.kind === 'peer' && event.message.type === 'join')
      payload = JSON.stringify({
        v: vaultId,
        e: { ...event, message: { ...event.message, avatar: null } },
      });
    return Buffer.byteLength(payload) > limit ? null : payload;
  }

  private receive(payload: string): void {
    try {
      const data = JSON.parse(payload) as { v?: unknown; e?: LiveEvent };
      if (typeof data.v === 'string' && UUID.test(data.v) && typeof data.e?.kind === 'string')
        this.dispatch(data.v, data.e);
    } catch {
      /* malformed notification */
    }
  }

  private dispatch(vaultId: string, event: LiveEvent): void {
    for (const listener of this.listeners.get(vaultId) ?? []) listener(event);
  }
}
