import type { Awareness } from 'y-protocols/awareness';

export interface RemoteCaret {
  client: number;
  name: string;
  color: string;
  anchor: unknown;
  head: unknown;
}

export function paintAwareness(
  awareness: Awareness,
  carets: readonly RemoteCaret[],
  painted: Set<number>,
): void {
  const added: number[] = [];
  const updated: number[] = [];
  const present = new Set<number>();
  for (const { client, name, color, anchor, head } of carets) {
    if (client === awareness.clientID) continue;
    present.add(client);
    const before = awareness.states.get(client);
    const next = {
      user: { name, color, colorLight: `${color}33` },
      cursor: { anchor, head },
    };
    awareness.meta.set(client, {
      clock: (awareness.meta.get(client)?.clock ?? 0) + 1,
      lastUpdated: Date.now(),
    });
    painted.add(client);
    if (before && JSON.stringify(before) === JSON.stringify(next)) continue;
    (before ? updated : added).push(client);
    awareness.states.set(client, next);
  }
  const removed = [...painted].filter((client) => !present.has(client));
  for (const client of removed) {
    awareness.states.delete(client);
    painted.delete(client);
  }
  if (!added.length && !updated.length && !removed.length) return;
  awareness.emit('change', [{ added, updated, removed }, 'remote']);
  awareness.emit('update', [{ added, updated, removed }, 'remote']);
}
