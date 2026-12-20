import type { DocumentSnapshot } from '@omnory/domain';
import {
  applyChanges,
  changeKey,
  type Change,
  type DocumentState,
  emptyState,
  invertChanges,
  mergeChanges,
  type Transaction,
} from './changes';

export type CommitSource = 'local' | 'undo' | 'redo' | 'load' | 'system' | 'remote' | 'restore';

export interface CommitOptions {
  coalesceKey?: string;
  record?: boolean;
  remote?: boolean;
  restored?: boolean;
}

type Listener = () => void;
type CommitListener = (changes: readonly Change[], source: CommitSource) => void;
type ChangeListener = (changes: readonly Change[] | null) => void;

const HISTORY_LIMIT = 300;

export class DocumentStore {
  private state: DocumentState = emptyState();
  private readonly listeners = new Set<Listener>();
  private readonly commitListeners = new Set<CommitListener>();
  private readonly changeListeners = new Set<ChangeListener>();
  private undoStack: Transaction[] = [];
  private redoStack: Transaction[] = [];
  private sealedKey: string | null = null;

  constructor(private readonly now: () => number = Date.now) {}

  getState = (): DocumentState => this.state;

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  onChange(listener: ChangeListener): () => void {
    this.changeListeners.add(listener);
    return () => this.changeListeners.delete(listener);
  }

  onCommit(listener: CommitListener): () => void {
    this.commitListeners.add(listener);
    return () => this.commitListeners.delete(listener);
  }

  load(snapshot: DocumentSnapshot): void {
    const changes: Change[] = [
      ...snapshot.blocks.map(
        (after) => ({ kind: 'block', id: after.id, before: null, after }) as Change,
      ),
      ...snapshot.placements.map(
        (after) => ({ kind: 'placement', id: after.id, before: null, after }) as Change,
      ),
      ...snapshot.connectors.map(
        (after) => ({ kind: 'connector', id: after.id, before: null, after }) as Change,
      ),
    ];
    this.state = applyChanges(emptyState(), changes);
    this.undoStack = [];
    this.redoStack = [];
    this.emit(changes, 'load');
  }

  reset(): void {
    this.state = emptyState();
    this.undoStack = [];
    this.redoStack = [];
    this.notify(null);
  }

  preview(changes: readonly Change[]): void {
    if (changes.length === 0) return;
    this.state = applyChanges(this.state, changes);
    this.notify(changes);
  }

  commit(label: string, changes: readonly Change[], options: CommitOptions = {}): void {
    const effective = changes.filter((change) => change.before !== change.after);
    if (effective.length === 0) return;
    this.state = applyChanges(this.state, effective);
    if (options.remote) {
      this.forgetHistory(effective);
      this.emit(effective, 'remote');
      return;
    }
    if (options.record !== false) this.record(label, effective, options.coalesceKey ?? null);
    this.emit(
      effective,
      options.restored ? 'restore' : options.record === false ? 'system' : 'local',
    );
  }

  private forgetHistory(changes: readonly Change[]): void {
    const touched = new Set(changes.map(changeKey));
    const untouched = (tx: Transaction) =>
      !tx.changes.some((change) => touched.has(changeKey(change)));
    this.undoStack = this.undoStack.filter(untouched);
    this.redoStack = this.redoStack.filter(untouched);
  }

  clearHistory(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.sealedKey = null;
  }

  sealCoalescing(): void {
    this.sealedKey = this.undoStack.at(-1)?.coalesceKey ?? null;
  }

  undo(): Transaction | null {
    const tx = this.undoStack.pop();
    if (!tx) return null;
    const inverse = invertChanges(tx.changes);
    this.state = applyChanges(this.state, inverse);
    this.redoStack.push(tx);
    this.sealedKey = null;
    this.emit(inverse, 'undo');
    return tx;
  }

  redo(): Transaction | null {
    const tx = this.redoStack.pop();
    if (!tx) return null;
    this.state = applyChanges(this.state, tx.changes);
    this.undoStack.push(tx);
    this.sealedKey = null;
    this.emit(tx.changes, 'redo');
    return tx;
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  private record(label: string, changes: Change[], coalesceKey: string | null): void {
    this.redoStack = [];
    const last = this.undoStack.at(-1);
    if (coalesceKey && last?.coalesceKey === coalesceKey && this.sealedKey !== coalesceKey) {
      const merged = mergeChanges(last.changes, changes);
      if (merged.length === 0) this.undoStack.pop();
      else this.undoStack[this.undoStack.length - 1] = { ...last, changes: merged, at: this.now() };
      return;
    }
    this.sealedKey = null;
    this.undoStack.push({ label, changes, coalesceKey, at: this.now() });
    if (this.undoStack.length > HISTORY_LIMIT) this.undoStack.shift();
  }

  private emit(changes: readonly Change[], source: CommitSource): void {
    this.notify(source === 'load' ? null : changes);
    for (const listener of this.commitListeners) listener(changes, source);
  }

  private notify(changes: readonly Change[] | null): void {
    for (const listener of this.changeListeners) listener(changes);
    for (const listener of this.listeners) listener();
  }
}
