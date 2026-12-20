import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AccountSession, VaultAccess } from '../domain/types.ts';

export interface RequestContext {
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  ip: string;
  now: number;
}

export interface SessionContext extends RequestContext {
  session: AccountSession;
}

export interface EntitledContext extends RequestContext {
  entitlement: VaultAccess['entitlement'];
}

export interface VaultContext extends RequestContext {
  vault: VaultAccess;
}
