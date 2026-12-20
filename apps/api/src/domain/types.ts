import type { Entitlement } from '../core/crypto.ts';

export interface AccountSession {
  accountId: string;
  sessionId: string;
  email: string;
}

export interface VaultAccess {
  vaultId: string;
  deviceId: string;
  entitlement: Entitlement;
}
