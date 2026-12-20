import type { WorkspaceShare } from '@omnory/api-client';

export interface LocalShare {
  shareId?: string | undefined;
  vaultId?: string | undefined;
}

export function missingShares(
  inbox: readonly WorkspaceShare[],
  local: readonly LocalShare[],
): WorkspaceShare[] {
  const here = new Set(local.flatMap((l) => [l.shareId, l.vaultId]));
  const byVault = new Map<string, WorkspaceShare>();
  const better = (a: WorkspaceShare, b: WorkspaceShare) =>
    a.role === b.role ? a.createdAt > b.createdAt : a.role === 'editor';
  for (const share of inbox) {
    if (share.revoked || here.has(share.vaultId) || here.has(share.id)) continue;
    const current = byVault.get(share.vaultId);
    if (!current || better(share, current)) byVault.set(share.vaultId, share);
  }
  return [...byVault.values()].sort((a, b) => b.createdAt - a.createdAt);
}
