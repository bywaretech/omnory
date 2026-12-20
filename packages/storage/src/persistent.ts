import type { VaultRepository } from '@omnory/application';
import type { Keyring } from '@omnory/crypto';
import type { RecordCodec } from './codec';
import type { SystemInfo } from './idb-repository';

export interface PersistentVaultRepository extends VaultRepository {
  readonly isSealed: boolean;
  readonly kind: 'indexeddb' | 'sqlite';
  wrapLocalCopy(bytes: Uint8Array): Promise<Uint8Array>;
  system(): Promise<SystemInfo>;
  useCodec(codec: RecordCodec): void;
  lock(): void;
  close(): void;
  reencode(codec: RecordCodec, keyring: Keyring | null): Promise<void>;
  setKeyring(keyring: Keyring | null): Promise<void>;
}
