import type { BlockId } from '@omnory/domain';
import type { DocumentStore } from './store';
const EMPTY: ReadonlySet<BlockId> = new Set();
export class ReferenceIndex {
  private readonly outgoing = new Map<BlockId, readonly BlockId[]>();
  private readonly incoming = new Map<BlockId, Set<BlockId>>();
  private readonly dispose: () => void;
  constructor(private readonly store: DocumentStore) {
    this.rebuild();
    this.dispose = store.onChange((changes) => {
      if (!changes) return this.rebuild();
      for (const change of changes)
        if (change.kind === 'block' && change.before?.references !== change.after?.references) {
          this.remove(change.id as BlockId);
          if (change.after) this.add(change.after.id, change.after.references);
        }
    });
  }
  backlinks(id: BlockId): ReadonlySet<BlockId> {
    return this.incoming.get(id) ?? EMPTY;
  }
  destroy() {
    this.dispose();
    this.outgoing.clear();
    this.incoming.clear();
  }
  private rebuild() {
    this.outgoing.clear();
    this.incoming.clear();
    for (const block of this.store.getState().blocks.values()) this.add(block.id, block.references);
  }
  private add(from: BlockId, refs: readonly BlockId[] | undefined) {
    if (!refs?.length) return;
    this.outgoing.set(from, refs);
    for (const target of refs) {
      let sources = this.incoming.get(target);
      if (!sources) {
        sources = new Set();
        this.incoming.set(target, sources);
      }
      sources.add(from);
    }
  }
  private remove(from: BlockId) {
    for (const target of this.outgoing.get(from) ?? []) {
      const sources = this.incoming.get(target);
      sources?.delete(from);
      if (!sources?.size) this.incoming.delete(target);
    }
    this.outgoing.delete(from);
  }
}
