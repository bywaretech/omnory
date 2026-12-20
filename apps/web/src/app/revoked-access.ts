import type { VaultRepository } from '@omnory/application';
import { VISUAL_VECTORS_KEY } from '../features/visual/protocol';

export const SEMANTIC_VECTORS_META = 'semanticVectors.v1';
export const collabKey = (blockId: string) => `collab:${blockId}`;

export interface RevokedAccess {
  shareId: string;
  role: 'viewer' | 'editor';
  revokedAt: number;
}

interface StoredAccess {
  shareId?: string;
  role?: string;
  revokedAt?: number;
}

export function readRevoked(access: StoredAccess | undefined | null): RevokedAccess | null {
  if (!access?.shareId || typeof access.revokedAt !== 'number') return null;
  return {
    shareId: access.shareId,
    role: access.role === 'viewer' ? 'viewer' : 'editor',
    revokedAt: access.revokedAt,
  };
}

export async function purgeRevoked(
  repository: VaultRepository,
  spaceName: string,
  now = Date.now(),
): Promise<RevokedAccess | null> {
  const access = await repository.getMeta<StoredAccess>('sharedAccess');
  if (!access?.shareId) return null;
  const existing = readRevoked(access);
  if (existing) return existing;
  const revoked: RevokedAccess = {
    shareId: access.shareId,
    role: access.role === 'viewer' ? 'viewer' : 'editor',
    revokedAt: now,
  };
  const { snapshot } = await repository.load();
  await repository.restore({
    replace: true,
    snapshot: { blocks: [], placements: [], connectors: [] },
    revisions: [],
    assets: [],
    meta: {
      ...Object.fromEntries(snapshot.blocks.map((block) => [collabKey(block.id), null])),
      sharedAccess: revoked,
      settings: { spaceName },
      syncIdentity: null,
      syncState: null,
      syncEnabled: null,
      camera: null,
      workspaceView: null,
      [SEMANTIC_VECTORS_META]: null,
      [VISUAL_VECTORS_KEY]: null,
    },
  });
  return revoked;
}
