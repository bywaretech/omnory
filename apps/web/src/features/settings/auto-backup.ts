import { savedBackupFolder, type BackupDirHandle } from '@omnory/storage';
import { createBackup } from '@omnory/transform';
import type { AppServices } from '../../app/services';
import { tr } from '../../app/tr';
import {
  type AutoBackupConfig,
  autoBackupName,
  isDue,
  namesToPrune,
  parseConfig,
} from './auto-backup-schedule';
import { collectBackup } from './restore';
import { collectWorkspaceBackup, lockedBackupSpaces } from './workspace-backup';

const KEY = 'omnory.autobackup.v1';
const TICK_MS = 30_000;
const RETRY_MS = 15 * 60_000;

export type AutoBackupStatus = {
  phase: 'off' | 'nofolder' | 'idle' | 'writing' | 'permission' | 'error';
  folder: string | null;
  at: number | null;
  /** Some workspaces were locked and left out of the last copy. */
  partial: boolean;
  /** Last copy was encrypted with the vault key. */
  encrypted: boolean;
};

interface Target {
  label(): Promise<string | null>;
  choose(): Promise<string | null>;
  clear(): Promise<void>;
  /** `false` when the browser needs the user to grant access again. */
  write(name: string, data: Uint8Array, keep: number): Promise<boolean>;
  authorize?(): Promise<boolean>;
}

type DirPicker = () => Promise<BackupDirHandle>;

function webTarget(): Target | null {
  const picker = (window as unknown as { showDirectoryPicker?: DirPicker }).showDirectoryPicker;
  if (typeof picker !== 'function') return null;
  return {
    label: async () => (await savedBackupFolder().catch(() => null))?.name ?? null,
    choose: async () => {
      const handle = await picker.call(window);
      await savedBackupFolder(handle);
      return handle.name;
    },
    clear: async () => void (await savedBackupFolder(null)),
    authorize: async () => {
      const handle = await savedBackupFolder();
      return !!handle && (await handle.requestPermission({ mode: 'readwrite' })) === 'granted';
    },
    write: async (name, data, keep) => {
      const dir = await savedBackupFolder();
      if (!dir) throw new Error('no folder');
      if ((await dir.queryPermission({ mode: 'readwrite' })) !== 'granted') return false;
      const file = await dir.getFileHandle(name, { create: true });
      const stream = await file.createWritable();
      try {
        await stream.write(new Blob([data as BlobPart]));
        await stream.close();
      } catch (error) {
        await stream.abort().catch(() => undefined);
        throw error;
      }
      const names: string[] = [];
      for await (const entry of dir.keys()) names.push(entry);
      for (const old of namesToPrune(names, keep))
        await dir.removeEntry(old).catch(() => undefined);
      return true;
    },
  };
}

export function readAutoBackupConfig(): AutoBackupConfig {
  try {
    return parseConfig(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return parseConfig(null);
  }
}

export class AutoBackup {
  private config = readAutoBackupConfig();
  private state: AutoBackupStatus = {
    phase: 'off',
    folder: null,
    at: null,
    partial: false,
    encrypted: false,
  };
  private readonly listeners = new Set<() => void>();
  private timer: ReturnType<typeof setInterval> | undefined;
  private running: Promise<void> | null = null;
  private target: Target | null = null;
  private stopped = false;
  private startupDone = false;
  private retryAt = 0;
  private failureNotified = false;

  constructor(private readonly services: AppServices) {}

  get supported(): boolean {
    if (this.services.mode.temporary || !this.services.mode.persistent) return false;
    return !!this.services.platform.backupFolder || webTarget() !== null;
  }
  getConfig = (): AutoBackupConfig => this.config;
  getStatus = (): AutoBackupStatus => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  private emit() {
    for (const listener of this.listeners) listener();
  }
  private setState(patch: Partial<AutoBackupStatus>) {
    this.state = { ...this.state, ...patch };
    this.emit();
  }
  private resolveTarget(): Target | null {
    const native = this.services.platform.backupFolder;
    if (native)
      return {
        label: () => native.get(),
        choose: () => native.choose(),
        clear: () => native.clear(),
        write: async (name, data, keep) => {
          await native.write(name, data, keep);
          return true;
        },
      };
    return webTarget();
  }
  private save(patch: Partial<AutoBackupConfig>) {
    this.config = { ...this.config, ...patch };
    try {
      localStorage.setItem(KEY, JSON.stringify(this.config));
    } catch {
      /* storage blocked: the schedule lasts until the app closes */
    }
    this.refreshPhase();
  }
  private refreshPhase() {
    if (this.state.phase === 'writing') return this.emit();
    if (!this.config.enabled) this.setState({ phase: 'off' });
    else if (!this.state.folder) this.setState({ phase: 'nofolder' });
    else if (this.state.phase === 'off' || this.state.phase === 'nofolder')
      this.setState({ phase: 'idle' });
    else this.emit();
  }

  async start(): Promise<void> {
    if (!this.supported) return;
    this.target = this.resolveTarget();
    const folder = await this.target?.label().catch(() => null);
    this.setState({ folder: folder ?? null, at: this.config.lastRun });
    this.refreshPhase();
    this.timer = setInterval(() => void this.tick(), TICK_MS);
    void this.tick();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    clearInterval(this.timer);
    await this.running;
    this.listeners.clear();
  }

  setEnabled(enabled: boolean): void {
    this.save({ enabled, lastRun: enabled ? Date.now() : this.config.lastRun });
    // Back up right away so the person sees it working and a fresh copy exists.
    if (enabled && this.state.folder) void this.runNow();
  }
  setTimes(times: string[]): void {
    this.save({ times });
  }
  setOnStart(onStart: boolean): void {
    this.save({ onStart });
  }
  setKeep(keep: number): void {
    this.save({ keep });
  }

  async chooseFolder(): Promise<void> {
    const label = await this.target?.choose();
    if (!label) return;
    this.setState({ folder: label, phase: this.config.enabled ? 'idle' : 'off' });
    this.refreshPhase();
    if (this.config.enabled) void this.runNow();
  }
  async clearFolder(): Promise<void> {
    await this.target?.clear();
    this.setState({ folder: null });
    this.refreshPhase();
  }
  async authorize(): Promise<void> {
    if (!(await this.target?.authorize?.())) return;
    this.setState({ phase: 'idle' });
    await this.runNow();
  }

  private async tick(): Promise<void> {
    if (this.stopped || this.running || !this.config.enabled || !this.state.folder) return;
    if (this.state.phase === 'permission') return;
    if (Date.now() < this.retryAt) return;
    const startup = this.config.onStart && !this.startupDone;
    if (startup || isDue(this.config, new Date())) await this.runNow();
    this.startupDone = true;
  }

  runNow(): Promise<void> {
    this.running ??= this.write().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async write(): Promise<void> {
    const target = this.target;
    const repo = this.services.mode.persistent;
    if (!target || !repo || this.stopped || this.services.isClosed || !this.state.folder) return;
    this.setState({ phase: 'writing' });
    try {
      let partial = false;
      let collected;
      if (this.services.mode.spaces && (await lockedBackupSpaces(this.services)).length === 0)
        collected = await collectWorkspaceBackup(this.services, {});
      else {
        partial = !!this.services.mode.spaces;
        collected = await collectBackup(this.services);
      }
      const plain = await createBackup(collected.data);
      const encrypted = this.services.mode.protected;
      const bytes = encrypted ? await repo.wrapLocalCopy(plain) : plain;
      if (this.stopped || this.services.isClosed) return;
      const now = new Date();
      const ok = await target.write(autoBackupName(now), bytes, this.config.keep);
      if (!ok) {
        this.setState({ phase: 'permission' });
        return;
      }
      this.failureNotified = false;
      this.retryAt = 0;
      this.save({ lastRun: now.getTime() });
      this.setState({
        phase: 'idle',
        at: now.getTime(),
        partial: partial || collected.gaps.assets + collected.gaps.records > 0,
        encrypted,
      });
    } catch {
      if (this.stopped) return;
      this.retryAt = Date.now() + RETRY_MS;
      this.setState({ phase: 'error' });
      if (!this.failureNotified) {
        this.failureNotified = true;
        void this.services.platform
          .notify(tr('autoBackup.failedTitle'), tr('autoBackup.failedBody'))
          .catch(() => false);
      }
    }
  }
}
