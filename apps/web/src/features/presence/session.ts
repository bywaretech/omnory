import type { DocumentStore } from '@omnory/application';
import { fromBase64, toBase64 } from '@omnory/crypto';
import type { Block, BlockId } from '@omnory/domain';
import type { CollabBinding } from '@omnory/editors';
import { COLLAB_REMOTE, COLLAB_STORE, type CollabDocs, type SyncKeys } from '@omnory/sync';
import { Awareness } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { latestPerFrame } from './inbox';
import { type LocalPresence, localPresence } from './local';
import { paintAwareness } from './paint';
import { readPresence } from './protocol';
import { LANDING_MS, type Peer, type PeerRole, peerColor, trackMoving, usePresence } from './store';

const PRESENCE_INTERVAL = 45;
const DOC_INTERVAL = 25;
const HEARTBEAT = 8_000;
const MAX_FRAME_CHARS = 200_000;

export interface LiveSessionDeps {
  docs: CollabDocs;
  keys: SyncKeys;
  store: DocumentStore;
  send(message: object): boolean;
  writable: boolean;
}

interface Editing {
  awareness: Awareness;
  binding: CollabBinding;
  remote: Set<number>;
}

function clientNumber(peer: string): number {
  let h = 2166136261;
  for (let i = 0; i < peer.length; i++) h = Math.imul(h ^ peer.charCodeAt(i), 16777619);
  return h >>> 0;
}

const external = (origin: unknown) => origin === COLLAB_REMOTE || origin === COLLAB_STORE;

export class LiveSession {
  private readonly editing = new Map<string, Editing>();
  private readonly outgoing = new Map<string, { lineage: string; updates: Uint8Array[] }>();
  private readonly listeners = new Set<() => void>();
  private readonly dispose: (() => void)[] = [];
  private presenceTimer: ReturnType<typeof setTimeout> | null = null;
  private landingTimer: ReturnType<typeof setTimeout> | null = null;
  private docTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly heartbeat: ReturnType<typeof setInterval>;
  private lastPresence = 0;
  private generation = 0;
  private self = '';
  private readonly inbox = latestPerFrame<LocalPresence>((latest) => {
    this.setPeers((peers) => {
      for (const [id, state] of latest) {
        const peer = peers.get(id);
        if (peer) peers.set(id, { ...peer, ...state });
      }
      return peers;
    });
    this.paintCarets();
  });

  constructor(private readonly deps: LiveSessionDeps) {
    this.dispose.push(
      deps.docs.onUpdate((id, lineage, update) => this.queue(id, lineage, update)),
      deps.docs.onBeforeRemote((id) => this.editing.get(id)?.binding.flush?.()),
      deps.docs.onReset((id) => {
        if (!this.release(id)) return;
        this.generation += 1;
        for (const listener of this.listeners) listener();
      }),
      localPresence.subscribe(() => this.schedulePresence()),
    );
    this.heartbeat = setInterval(() => this.publish(), HEARTBEAT);
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  version = () => this.generation;

  binding(block: Block): CollabBinding | null {
    if (!this.deps.writable) return null;
    const handle = this.deps.docs.open(block);
    if (!handle) return null;
    const existing = this.editing.get(block.id);
    if (existing?.binding.doc === handle.doc) return existing.binding;
    this.release(block.id);
    const awareness = new Awareness(handle.doc);
    const color = peerColor(this.self || block.id);
    const binding: CollabBinding = {
      key: `${block.id}:${handle.lineage}:${handle.doc.clientID}`,
      doc: handle.doc,
      awareness,
      user: { name: '', color },
      external,
    };
    awareness.on('update', (_change: unknown, origin: unknown) => {
      if (origin !== 'local') return;
      const cursor = awareness.getLocalState()?.['cursor'] as
        { anchor?: unknown; head?: unknown } | null | undefined;
      if (cursor?.anchor && cursor.head)
        localPresence.set({
          caret: {
            block: block.id,
            anchor: JSON.parse(JSON.stringify(cursor.anchor)),
            head: JSON.parse(JSON.stringify(cursor.head)),
          },
        });
      else if (localPresence.get().caret?.block === block.id) localPresence.set({ caret: null });
    });
    this.editing.set(block.id, { awareness, binding, remote: new Set() });
    queueMicrotask(() => this.paintCarets());
    return binding;
  }

  handle(message: Record<string, unknown>): void {
    const from = message['from'];
    if (message['type'] === 'ready') {
      this.self = typeof message['self'] === 'string' ? message['self'] : '';
      this.setPeers(() => new Map());
      return;
    }
    if (typeof from !== 'string' || from.length > 64) return;
    if (message['type'] === 'join') return this.join(from, message);
    if (message['type'] === 'leave') {
      this.setPeers((peers) => {
        peers.delete(from);
        return peers;
      });
      return this.paintCarets();
    }
    const peer = usePresence.getState().peers.get(from);
    const { channel, ct } = message;
    if (message['type'] !== 'relay' || !peer || typeof ct !== 'string') return;
    try {
      if (channel === 'presence') this.receivePresence(peer, ct);
      else if (channel === 'doc' && peer.role !== 'viewer') this.receiveDoc(ct);
    } catch {
      /* frame sealed with another key or malformed */
    }
  }

  connected(value: boolean): void {
    if (value) {
      this.publish();
      return;
    }
    this.inbox.clear();
    this.setPeers(() => new Map());
    this.paintCarets();
  }

  destroy(): void {
    this.inbox.clear();
    for (const off of this.dispose) off();
    clearInterval(this.heartbeat);
    if (this.presenceTimer) clearTimeout(this.presenceTimer);
    if (this.docTimer) clearTimeout(this.docTimer);
    if (this.landingTimer) clearTimeout(this.landingTimer);
    for (const id of [...this.editing.keys()]) this.release(id);
    this.listeners.clear();
    this.setPeers(() => new Map());
    usePresence.setState({ following: null });
  }

  private release(id: string): boolean {
    const entry = this.editing.get(id);
    if (!entry) return false;
    this.editing.delete(id);
    entry.awareness.destroy();
    return true;
  }

  private setPeers(update: (peers: Map<string, Peer>) => Map<string, Peer>): void {
    usePresence.setState((state) => {
      const peers = update(new Map(state.peers));
      return { peers, moving: trackMoving(state.moving, peers, Date.now()) };
    });
    const landing = [...usePresence.getState().moving.values()].some((m) => m.dropped !== null);
    if (!landing || this.landingTimer) return;
    this.landingTimer = setTimeout(() => {
      this.landingTimer = null;
      this.setPeers((peers) => peers);
    }, LANDING_MS);
  }

  private join(from: string, message: Record<string, unknown>): void {
    const role = message['role'];
    const user = typeof message['user'] === 'string' ? message['user'].slice(0, 64) : null;
    const avatar = typeof message['avatar'] === 'string' ? message['avatar'] : null;
    this.setPeers((peers) =>
      peers.set(from, {
        cursor: null,
        view: null,
        selection: [],
        editing: null,
        drag: null,
        caret: null,
        field: null,
        pin: null,
        ...peers.get(from),
        id: from,
        role: (role === 'owner' || role === 'editor' ? role : 'viewer') as PeerRole,
        user,
        name: typeof message['name'] === 'string' ? message['name'].slice(0, 80) : '',
        avatar,
        color: peerColor(from),
      }),
    );
    this.schedulePresence();
  }

  private receivePresence(peer: Peer, ct: string): void {
    const state = readPresence(this.deps.keys.openJson('live:presence', ct));
    if (state) this.inbox.push(peer.id, state);
  }

  private receiveDoc(ct: string): void {
    const frame = this.deps.keys.openJson('live:doc', ct) as {
      b?: unknown;
      l?: unknown;
      u?: unknown;
    };
    if (typeof frame.b !== 'string' || typeof frame.l !== 'string' || typeof frame.u !== 'string')
      return;
    this.deps.docs.prepare(frame.b);
    const block = this.deps.store.getState().blocks.get(frame.b as BlockId);
    if (!block) return;
    const content = this.deps.docs.applyLive(block, frame.l, fromBase64(frame.u));
    if (!content) return;
    const current = this.deps.store.getState().blocks.get(block.id)!;
    this.deps.store.commit(
      'sync',
      [{ kind: 'block', id: current.id, before: current, after: { ...current, content } }],
      { remote: true, record: false },
    );
  }

  private paintCarets(): void {
    const peers = [...usePresence.getState().peers.values()];
    for (const [blockId, { awareness, remote }] of this.editing) {
      const carets = peers
        .filter((peer) => peer.caret?.block === blockId)
        .map((peer) => ({
          client: clientNumber(peer.id),
          name: peer.name || '•',
          color: peer.color,
          anchor: peer.caret!.anchor,
          head: peer.caret!.head,
        }));
      paintAwareness(awareness, carets, remote);
    }
  }

  private schedulePresence(): void {
    if (this.presenceTimer) return;
    const wait = Math.max(0, PRESENCE_INTERVAL - (Date.now() - this.lastPresence));
    this.presenceTimer = setTimeout(() => {
      this.presenceTimer = null;
      this.publish();
    }, wait);
  }

  private publish(): void {
    if (usePresence.getState().peers.size === 0) return;
    this.lastPresence = Date.now();
    this.deps.send({
      type: 'relay',
      channel: 'presence',
      ct: this.deps.keys.sealJson('live:presence', localPresence.get()),
    });
  }

  private queue(id: string, lineage: string, update: Uint8Array): void {
    if (!this.deps.writable || usePresence.getState().peers.size === 0) return;
    const pending = this.outgoing.get(id);
    if (pending?.lineage === lineage) pending.updates.push(update);
    else this.outgoing.set(id, { lineage, updates: [update] });
    this.docTimer ??= setTimeout(() => {
      this.docTimer = null;
      this.flushDocs();
    }, DOC_INTERVAL);
  }

  private flushDocs(): void {
    for (const [id, { lineage, updates }] of this.outgoing) {
      const ct = this.deps.keys.sealJson('live:doc', {
        b: id,
        l: lineage,
        u: toBase64(Y.mergeUpdates(updates)),
      });
      if (ct.length <= MAX_FRAME_CHARS) this.deps.send({ type: 'relay', channel: 'doc', ct });
    }
    this.outgoing.clear();
  }
}
