import type { BlockId, Placement } from '@omnory/domain';
import { type Rect, SpatialIndex } from '@omnory/workspace';
import type { DocumentState } from './changes';
import type { DocumentStore } from './store';

export const placementRect = (p: Placement): Rect => ({ x: p.x, y: p.y, w: p.w, h: p.h });

export class SpatialSync {
  readonly index = new SpatialIndex();
  readonly solid = new SpatialIndex();
  readonly frames = new Set<BlockId>();
  private readonly dispose: () => void;

  constructor(store: DocumentStore) {
    this.rebuild(store.getState());
    this.dispose = store.onChange((changes) => {
      const state = store.getState();
      if (!changes) {
        this.rebuild(state);
        return;
      }
      for (const change of changes) {
        if (change.kind === 'connector') continue;
        this.refresh(state, change.id as BlockId);
      }
    });
  }

  destroy(): void {
    this.dispose();
  }

  private refresh(state: DocumentState, id: BlockId): void {
    const block = state.blocks.get(id);
    const placement = state.placements.get(id);
    if (!block || !placement || block.deletedAt !== null) {
      this.index.remove(id);
      this.solid.remove(id);
      this.frames.delete(id);
      return;
    }
    const rect = placementRect(placement);
    this.index.upsert(id, rect);
    if (block.content.kind === 'frame') {
      this.frames.add(id);
      this.solid.remove(id);
    } else {
      this.frames.delete(id);
      this.solid.upsert(id, rect);
    }
  }

  private rebuild(state: DocumentState): void {
    const items: { id: string; rect: Rect }[] = [];
    const solid: { id: string; rect: Rect }[] = [];
    this.frames.clear();
    for (const placement of state.placements.values()) {
      const block = state.blocks.get(placement.id);
      if (!block || block.deletedAt !== null) continue;
      const item = { id: placement.id, rect: placementRect(placement) };
      items.push(item);
      if (block.content.kind === 'frame') this.frames.add(placement.id);
      else solid.push(item);
    }
    this.index.load(items);
    this.solid.load(solid);
  }
}
