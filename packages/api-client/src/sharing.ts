import { defaultFetcher, type Fetcher, joinUrl, request, requestJson } from './http';
import type { EntitlementGrant } from './types';
export type ShareRole = 'viewer' | 'editor';
export interface WorkspaceShare {
  id: string;
  vaultId: string;
  email: string | null;
  role: ShareRole;
  expiresAt: number;
  createdAt: number;
  revoked: boolean;
  owner?: { name: string; email: string } | null;
  members?: { id: string; email: string; name: string; joinedAt: number; revoked: boolean }[];
}
export interface ShareAcceptance {
  shareId: string;
  vaultId: string;
  role: ShareRole;
  deviceId: string;
  token: string;
  wrappedKey: string;
  salt: string;
  guest: boolean;
}
export interface ShareChallenge {
  salt: string;
  role: ShareRole;
  requiresAccount: boolean;
  own: boolean;
  joinedVault?: string;
}

export class SharingApi {
  constructor(
    private readonly base: string,
    private readonly fetcher: Fetcher = defaultFetcher,
  ) {}
  private url(p: string) {
    return joinUrl(this.base, p);
  }
  create(
    token: string,
    vault: string,
    input: {
      role: ShareRole;
      email: string | null;
      proof: string;
      salt: string;
      wrappedKey: string;
      expiresAt: number;
    },
  ): Promise<WorkspaceShare> {
    return requestJson(this.fetcher, this.url(`/v1/account/vaults/${vault}/shares`), {
      method: 'POST',
      token,
      json: input,
    });
  }
  list(token: string, vault: string): Promise<{ shares: WorkspaceShare[] }> {
    return requestJson(this.fetcher, this.url(`/v1/account/vaults/${vault}/shares`), { token });
  }
  inbox(token: string): Promise<{ shares: WorkspaceShare[] }> {
    return requestJson(this.fetcher, this.url('/v1/account/shared'), { token });
  }
  challenge(id: string, token?: string): Promise<ShareChallenge> {
    return requestJson(this.fetcher, this.url(`/v1/shares/${id}/challenge`), {
      method: 'POST',
      token,
    });
  }
  accept(
    id: string,
    proof: string,
    deviceName: string,
    token?: string,
    resume?: string,
  ): Promise<ShareAcceptance> {
    return requestJson(this.fetcher, this.url(`/v1/shares/${id}/accept`), {
      method: 'POST',
      token,
      json: { proof, deviceName, resume },
    });
  }
  guest(id: string, token: string): Promise<EntitlementGrant> {
    return requestJson(this.fetcher, this.url(`/v1/shares/${id}/guest`), { method: 'POST', token });
  }
  async revoke(token: string, id: string) {
    await request(this.fetcher, this.url(`/v1/shares/${id}`), { method: 'DELETE', token });
  }
  async remove(token: string, id: string, account: string) {
    await request(this.fetcher, this.url(`/v1/shares/${id}/members/${account}`), {
      method: 'DELETE',
      token,
    });
  }
}
