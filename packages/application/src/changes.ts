import type {
  Block,
  BlockId,
  Connector,
  ConnectorId,
  EntityKind,
  EntityMap,
  Placement,
} from '@omnory/domain';

export type Change = {
  [K in EntityKind]: {
    kind: K;
    id: string;
    before: EntityMap[K] | null;
    after: EntityMap[K] | null;
  };
}[EntityKind];

export interface Transaction {
  label: string;
  changes: Change[];
  coalesceKey: string | null;
  at: number;
}

export interface DocumentState {
  readonly blocks: ReadonlyMap<BlockId, Block>;
  readonly placements: ReadonlyMap<BlockId, Placement>;
  readonly connectors: ReadonlyMap<ConnectorId, Connector>;
  readonly revision: number;
}

export const emptyState = (): DocumentState => ({
  blocks: new Map(),
  placements: new Map(),
  connectors: new Map(),
  revision: 0,
});

export function changeKey(change: Change): string {
  return `${change.kind}:${change.id}`;
}

export function invertChanges(changes: readonly Change[]): Change[] {
  return changes
    .map((change) => ({ ...change, before: change.after, after: change.before }) as Change)
    .reverse();
}

export function mergeChanges(base: readonly Change[], next: readonly Change[]): Change[] {
  const merged = new Map<string, Change>();
  for (const change of base) merged.set(changeKey(change), change);
  for (const change of next) {
    const key = changeKey(change);
    const existing = merged.get(key);
    merged.set(key, existing ? ({ ...change, before: existing.before } as Change) : change);
  }
  return [...merged.values()].filter((change) => change.before !== change.after);
}

export function applyChanges(state: DocumentState, changes: readonly Change[]): DocumentState {
  if (changes.length === 0) return state;
  let blocks: Map<BlockId, Block> | null = null;
  let placements: Map<BlockId, Placement> | null = null;
  let connectors: Map<ConnectorId, Connector> | null = null;
  for (const change of changes) {
    switch (change.kind) {
      case 'block':
        blocks ??= new Map(state.blocks);
        if (change.after) blocks.set(change.id as BlockId, change.after);
        else blocks.delete(change.id as BlockId);
        break;
      case 'placement':
        placements ??= new Map(state.placements);
        if (change.after) placements.set(change.id as BlockId, change.after);
        else placements.delete(change.id as BlockId);
        break;
      case 'connector':
        connectors ??= new Map(state.connectors);
        if (change.after) connectors.set(change.id as ConnectorId, change.after);
        else connectors.delete(change.id as ConnectorId);
        break;
    }
  }
  return {
    blocks: blocks ?? state.blocks,
    placements: placements ?? state.placements,
    connectors: connectors ?? state.connectors,
    revision: state.revision + 1,
  };
}

export const blockChange = (before: Block | null, after: Block | null): Change => ({
  kind: 'block',
  id: (after ?? before)!.id,
  before,
  after,
});

export const placementChange = (before: Placement | null, after: Placement | null): Change => ({
  kind: 'placement',
  id: (after ?? before)!.id,
  before,
  after,
});

export const connectorChange = (before: Connector | null, after: Connector | null): Change => ({
  kind: 'connector',
  id: (after ?? before)!.id,
  before,
  after,
});
