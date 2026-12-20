import type { ShareChallenge } from '@omnory/api-client';

interface Spaces {
  getSnapshot(): { spaces: readonly { id: string }[] };
  repository(id: string): Promise<{ getMeta<T>(key: string): Promise<T | undefined> }>;
}

export async function localAccess(
  manager: Spaces,
  shareId: string,
  challenge: ShareChallenge,
): Promise<string | null> {
  for (const space of manager.getSnapshot().spaces) {
    try {
      const repository = await manager.repository(space.id);
      const access = await repository.getMeta<{
        shareId?: string;
        role?: string;
        revokedAt?: number;
      } | null>('sharedAccess');
      if (!access?.shareId || access.revokedAt !== undefined || access.role !== challenge.role)
        continue;
      const identity = await repository.getMeta<{ vaultId?: string } | null>('syncIdentity');
      if (!identity) continue;
      if (access.shareId === shareId || identity.vaultId === challenge.joinedVault) return space.id;
    } catch {
      /* locked or unreadable workspace */
    }
  }
  return null;
}
