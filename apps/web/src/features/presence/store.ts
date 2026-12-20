import { create } from 'zustand';
import type { DragRect, LocalPresence } from './local';

export type PeerRole = 'owner' | 'editor' | 'viewer';

export interface Peer extends LocalPresence {
  id: string;
  role: PeerRole;
  user: string | null;
  name: string;
  avatar: string | null;
  color: string;
}

export interface Moving {
  peer: string;
  rect: DragRect;
  dropped: number | null;
}

interface PresenceState {
  peers: ReadonlyMap<string, Peer>;
  moving: ReadonlyMap<string, Moving>;
  following: string | null;
}

export const usePresence = create<PresenceState>(() => ({
  peers: new Map(),
  moving: new Map(),
  following: null,
}));

export const LANDING_MS = 1_500;

export function trackMoving(
  moving: ReadonlyMap<string, Moving>,
  peers: ReadonlyMap<string, Peer>,
  now: number,
): ReadonlyMap<string, Moving> {
  const next = new Map<string, Moving>();
  for (const peer of peers.values())
    for (const rect of peer.drag ?? []) next.set(rect.id, { peer: peer.id, rect, dropped: null });
  for (const [id, entry] of moving) {
    if (next.has(id) || !peers.has(entry.peer)) continue;
    const dropped = entry.dropped ?? now;
    if (now - dropped < LANDING_MS) next.set(id, { ...entry, dropped });
  }
  const same =
    next.size === moving.size &&
    [...next].every(([id, entry]) => {
      const before = moving.get(id);
      return before?.rect === entry.rect && before.dropped === entry.dropped;
    });
  return same ? moving : next;
}

export const heldByPeer = (id: string): boolean =>
  usePresence.getState().moving.get(id)?.dropped === null;

export const rosterKey = (peers: ReadonlyMap<string, Peer>): string =>
  [...peers.values()]
    .map((p) => `${p.id}|${p.user}|${p.name}|${p.role}|${p.editing ? 1 : 0}|${p.avatar?.length}`)
    .join('\n');

const COLORS = [
  '#d6336c',
  '#7048e8',
  '#1971c2',
  '#0b7285',
  '#2b8a3e',
  '#c2410c',
  '#9c36b5',
  '#364fc7',
];

export function peerColor(key: string): string {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return COLORS[(h >>> 0) % COLORS.length]!;
}

export interface Person {
  key: string;
  peer: Peer;
  sessions: Peer[];
}

export function people(peers: ReadonlyMap<string, Peer>): Person[] {
  const grouped = new Map<string, Peer[]>();
  for (const peer of peers.values()) {
    const key = peer.user ?? peer.id;
    grouped.set(key, [...(grouped.get(key) ?? []), peer]);
  }
  return [...grouped].map(([key, sessions]) => ({
    key,
    sessions,
    peer: sessions.find((s) => s.editing) ?? sessions.find((s) => s.cursor) ?? sessions[0]!,
  }));
}
