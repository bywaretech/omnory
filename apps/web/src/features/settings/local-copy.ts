import { savedCopyTarget, type CopyFileHandle } from '@omnory/storage';
import { createBackup } from '@omnory/transform';
import type { AppServices } from '../../app/services';
import { collectBackup } from './restore';

type CopyStatus = {
  phase: 'off' | 'ready' | 'pending' | 'writing' | 'permission' | 'error';
  name?: string;
  at?: number;
};
type Picker = (options: {
  suggestedName: string;
  types: { description: string; accept: Record<string, string[]> }[];
}) => Promise<CopyFileHandle>;

export class LocalCopy {
  private handle: CopyFileHandle | null = null;
  private state: CopyStatus = { phase: 'off' };
  private readonly listeners = new Set<() => void>();
  private interval: ReturnType<typeof setInterval> | undefined;
  private running: Promise<void> | null = null;
  private stopped = false;
  private dirty = true;
  private dispose: (() => void) | undefined;
  constructor(private readonly services: AppServices) {}
  get supported(): boolean {
    return (
      this.services.platform.capabilities.kind === 'web' &&
      typeof (window as unknown as { showSaveFilePicker?: Picker }).showSaveFilePicker ===
        'function' &&
      !this.services.mode.temporary
    );
  }
  getStatus = (): CopyStatus => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  private set(state: CopyStatus) {
    this.state = state;
    for (const listener of this.listeners) listener();
  }
  markDirty(): void {
    this.dirty = true;
    if (this.state.phase === 'ready' || this.state.phase === 'pending')
      this.set({ ...this.state, phase: 'pending' });
  }

  async start(): Promise<void> {
    if (!this.supported) return;
    this.dispose = this.services.store.onCommit(() => this.markDirty());
    this.handle = await savedCopyTarget(undefined, this.services.workspaceId).catch(() => null);
    if (this.handle) this.set({ phase: 'permission', name: this.handle.name });
    this.interval = setInterval(() => {
      if (this.dirty && (this.state.phase === 'ready' || this.state.phase === 'pending'))
        void this.update();
    }, 30_000);
  }
  async connect(): Promise<void> {
    if (!this.services.mode.protected || !this.supported)
      throw new Error('protected vault required');
    const picker = (window as unknown as { showSaveFilePicker: Picker }).showSaveFilePicker;
    const handle = await picker.call(window, {
      suggestedName: 'Omnory-local.omnory',
      types: [{ description: 'Omnory', accept: { 'application/octet-stream': ['.omnory'] } }],
    });
    this.handle = handle;
    await savedCopyTarget(handle, this.services.workspaceId);
    await this.update();
  }
  async authorize(): Promise<void> {
    if (!this.handle) return;
    const permission = await this.handle.requestPermission({ mode: 'readwrite' });
    if (permission === 'granted') await this.update();
    else this.set({ phase: 'permission', name: this.handle.name, at: this.state.at });
  }
  update(): Promise<void> {
    this.running ??= this.write().finally(() => {
      this.running = null;
    });
    return this.running;
  }
  private async write(): Promise<void> {
    const handle = this.handle;
    const repo = this.services.mode.persistent;
    if (!handle || !repo || this.stopped) return;
    if (!this.services.mode.protected) {
      this.set({ phase: 'permission', name: handle.name, at: this.state.at });
      return;
    }
    try {
      if ((await handle.queryPermission({ mode: 'readwrite' })) !== 'granted') {
        this.set({ phase: 'permission', name: handle.name, at: this.state.at });
        return;
      }
      this.set({ ...this.state, phase: 'writing', name: handle.name });
      this.dirty = false;
      const { data } = await collectBackup(this.services);
      const bytes = await repo.wrapLocalCopy(await createBackup(data));
      if (this.stopped || this.services.isClosed || handle !== this.handle) return;
      const stream = await handle.createWritable();
      try {
        await stream.write(new Blob([bytes as BlobPart]));
        if (this.stopped || this.services.isClosed || handle !== this.handle) {
          await stream.abort();
          return;
        }
        await stream.close();
      } catch (error) {
        await stream.abort().catch(() => undefined);
        throw error;
      }
      this.set({ phase: this.dirty ? 'pending' : 'ready', name: handle.name, at: Date.now() });
    } catch {
      this.dirty = true;
      if (!this.stopped) this.set({ ...this.state, phase: 'error', name: handle.name });
    }
  }
  async disconnect(): Promise<void> {
    this.handle = null;
    await this.running;
    await savedCopyTarget(null, this.services.workspaceId);
    this.set({ phase: 'off' });
  }
  async stop(): Promise<void> {
    this.stopped = true;
    clearInterval(this.interval);
    this.dispose?.();
    await this.running;
    this.listeners.clear();
  }
}
