import type { Block, BlockId, Placement } from '@omnory/domain';
import type { DocumentState } from './changes';

export function liveBlocks(state: DocumentState): Block[] {
  const result: Block[] = [];
  for (const block of state.blocks.values()) if (block.deletedAt === null) result.push(block);
  return result;
}

export function trashedBlocks(state: DocumentState): Block[] {
  return [...state.blocks.values()]
    .filter((block) => block.deletedAt !== null)
    .sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0));
}

export function livePlacements(state: DocumentState, ids?: Iterable<BlockId>): Placement[] {
  const result: Placement[] = [];
  const source = ids ? [...ids].map((id) => state.placements.get(id)) : state.placements.values();
  for (const placement of source) {
    if (!placement) continue;
    const block = state.blocks.get(placement.id);
    if (block && block.deletedAt === null) result.push(placement);
  }
  return result;
}

export function expiredTrash(state: DocumentState, now: number, retentionDays: number): BlockId[] {
  if (retentionDays <= 0) return [];
  const limit = now - retentionDays * 86_400_000;
  return trashedBlocks(state)
    .filter((block) => (block.deletedAt ?? now) < limit)
    .map((block) => block.id);
}
