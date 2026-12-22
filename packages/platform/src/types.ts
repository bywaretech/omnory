export type SaveOutcome = 'saved' | 'cancelled';

export interface SaveRequest {
  suggestedName: string;
  mime: string;
  data: Uint8Array;
}

export interface OpenedFile {
  name: string;
  data: Uint8Array;
}

export interface StorageInfo {
  persisted: boolean | null;
  usage: number | null;
  quota: number | null;
}

export interface PlatformCapabilities {
  kind: 'web' | 'desktop';
  os: 'mac' | 'windows' | 'linux' | 'other';
  nativeSaveDialog: boolean;
  persistentStorage: boolean;
  serviceWorker: boolean;
  globalShortcut: boolean;
}

export interface VaultKeychain {
  store(workspace: string, key: Uint8Array): Promise<void>;
  load(workspace: string): Promise<Uint8Array | null>;
  forget(workspace: string): Promise<void>;
}

/** Folder for scheduled backups. The path stays on the native side; the UI only sees a label. */
export interface BackupFolder {
  get(): Promise<string | null>;
  choose(): Promise<string | null>;
  clear(): Promise<void>;
  write(name: string, data: Uint8Array, keep: number): Promise<void>;
}

export interface Platform {
  readonly capabilities: PlatformCapabilities;
  setUiLocale?(locale: 'pt-BR' | 'en-US'): Promise<void>;
  saveFile(request: SaveRequest): Promise<SaveOutcome>;
  openExternal(url: string): Promise<boolean>;
  storageInfo(): Promise<StorageInfo>;
  requestPersistence(): Promise<boolean>;
  setCaptureShortcut(
    accelerator: string | null,
  ): Promise<{ ok: true } | { ok: false; reason: string }>;
  notify(title: string, body: string): Promise<boolean>;
  notificationsAllowed(request: boolean): Promise<boolean>;
  vaultKeys?: VaultKeychain;
  backupFolder?: BackupFolder;
}
