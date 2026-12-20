import { DomainError, isDomainError } from '@omnory/domain';
import { changeKey, type DocumentState } from './changes';
import type { EntityWrite, VaultRepository } from './ports';
import type { DocumentStore } from './store';

export type SaveStatus =
  | { phase: 'idle' }
  | { phase: 'pending' }
  | { phase: 'saving' }
  | { phase: 'saved'; at: number }
  | { phase: 'error'; error: DomainError; attempt: number };

const RETRY_DELAYS = [1500, 4000, 10_000, 30_000];

export class PersistenceCoordinator {
  private dirty = new Map<string, { kind: EntityWrite['kind']; id: string }>();
  private status: SaveStatus = { phase: 'idle' };
  private readonly listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inFlight: Promise<void> | null = null;
  private attempt = 0;
  private readonly dispose: () => void;
  private enabled = true;
  companion: ((blockIds: string[]) => Record<string, unknown>) | null = null;

  constructor(
    private readonly store: DocumentStore,
    private readonly repository: VaultRepository,
    private readonly debounceMs = 250,
  ) {
    this.dispose = store.onCommit((changes, source) => {
      if (source === 'load') return;
      if (source === 'restore') {
        this.setStatus({ phase: 'saved', at: Date.now() });
        return;
      }
      for (const change of changes)
        this.dirty.set(changeKey(change), { kind: change.kind, id: change.id });
      this.schedule(this.debounceMs);
    });
  }

  getStatus = (): SaveStatus => this.status;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  get hasUnsaved(): boolean {
    return this.dirty.size > 0 || this.inFlight !== null;
  }

  pause(): void {
    this.enabled = false;
    if (this.timer) clearTimeout(this.timer);
  }

  resume(): void {
    this.enabled = true;
    if (this.dirty.size > 0) this.schedule(0);
  }

  destroy(): void {
    this.pause();
    this.dispose();
    this.listeners.clear();
  }

  async flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.inFlight) await this.inFlight;
    if (this.dirty.size === 0 || !this.enabled) return;
    const pending = this.dirty;
    this.dirty = new Map();
    const batch = this.collect(this.store.getState(), pending.values());
    const meta = this.companion?.(
      batch.flatMap((write) => (write.kind === 'block' && write.value ? [write.id] : [])),
    );
    this.setStatus({ phase: 'saving' });
    this.inFlight = (
      meta && Object.keys(meta).length > 0
        ? this.repository.write(batch, meta)
        : this.repository.write(batch)
    )
      .then(() => {
        this.attempt = 0;
        this.setStatus(
          this.dirty.size > 0 ? { phase: 'pending' } : { phase: 'saved', at: Date.now() },
        );
      })
      .catch((error: unknown) => {
        for (const [key, value] of pending) if (!this.dirty.has(key)) this.dirty.set(key, value);
        const domainError = isDomainError(error)
          ? error
          : new DomainError('storage.unavailable', undefined, { cause: error });
        this.attempt += 1;
        this.setStatus({ phase: 'error', error: domainError, attempt: this.attempt });
        const delay = RETRY_DELAYS[Math.min(this.attempt - 1, RETRY_DELAYS.length - 1)]!;
        this.schedule(delay);
      })
      .finally(() => {
        this.inFlight = null;
      });
    await this.inFlight;
    if (this.dirty.size > 0 && this.status.phase !== 'error') await this.flush();
  }

  async requireSaved(): Promise<void> {
    await this.flush();
    if (this.hasUnsaved)
      throw this.status.phase === 'error'
        ? this.status.error
        : new DomainError('storage.unavailable');
  }

  retry(): Promise<void> {
    this.attempt = 0;
    return this.flush();
  }

  private collect(
    state: DocumentState,
    entries: Iterable<{ kind: EntityWrite['kind']; id: string }>,
  ): EntityWrite[] {
    const batch: EntityWrite[] = [];
    for (const { kind, id } of entries) {
      if (kind === 'block') batch.push({ kind, id, value: state.blocks.get(id as never) ?? null });
      if (kind === 'placement')
        batch.push({ kind, id, value: state.placements.get(id as never) ?? null });
      if (kind === 'connector')
        batch.push({ kind, id, value: state.connectors.get(id as never) ?? null });
    }
    return batch;
  }

  private schedule(delay: number): void {
    if (!this.enabled) return;
    if (this.status.phase !== 'error' && this.status.phase !== 'saving')
      this.setStatus({ phase: 'pending' });
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, delay);
  }

  private setStatus(status: SaveStatus): void {
    this.status = status;
    for (const listener of this.listeners) listener();
  }
}
