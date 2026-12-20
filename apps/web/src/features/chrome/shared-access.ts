import { AccountApi, ApiError, SharingApi } from '@omnory/api-client';
import { useEffect, useState } from 'react';
import type { useSpaceNavigation } from '../../app/space-context';
import { apiBaseUrl } from '../account/api-base';

const RECHECK_MS = 60_000;

export interface SharedAccess {
  role: 'viewer' | 'editor';
  state: 'checking' | 'active' | 'revoked' | 'unknown';
}

interface Identity {
  vaultId: string;
  deviceId: string;
  token: string;
  guest?: boolean;
}

type Navigation = NonNullable<ReturnType<typeof useSpaceNavigation>>;

async function check(nav: Navigation, spaceId: string): Promise<SharedAccess | null> {
  try {
    const meta = await nav.manager.peekMeta(spaceId, [
      'sharedAccess',
      'syncIdentity',
      'accountSession',
    ]);
    const access = meta?.['sharedAccess'] as {
      shareId?: string;
      role?: 'viewer' | 'editor';
      revokedAt?: number;
    } | null;
    if (!access?.shareId) return null;
    const role = access.role === 'viewer' ? 'viewer' : 'editor';
    if (typeof access.revokedAt === 'number') return { role, state: 'revoked' };
    const identity = meta?.['syncIdentity'] as Identity | null;
    const session = meta?.['accountSession'] as { token: string } | null;
    if (!identity) return { role, state: 'unknown' };
    try {
      if (identity.guest)
        await new SharingApi(apiBaseUrl()).guest(
          access.shareId,
          `${identity.deviceId}.${identity.token}`,
        );
      else if (session?.token)
        await new AccountApi(apiBaseUrl()).entitlement(
          session.token,
          identity.vaultId,
          access.shareId,
        );
      else return { role, state: 'unknown' };
      return { role, state: 'active' };
    } catch (error) {
      const lost = error instanceof ApiError && error.code === 'share_revoked';
      return { role, state: lost ? 'revoked' : 'unknown' };
    }
  } catch {
    return null;
  }
}

export function useSharedAccess(
  nav: Navigation,
  spaceIds: readonly string[],
  trigger: unknown,
): ReadonlyMap<string, SharedAccess> {
  const [result, setResult] = useState<ReadonlyMap<string, SharedAccess>>(new Map());
  const [tick, setTick] = useState(0);
  const key = spaceIds.join(',');
  useEffect(() => {
    const timer = setInterval(() => setTick((n) => n + 1), RECHECK_MS);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    let live = true;
    void Promise.all(spaceIds.map(async (id) => [id, await check(nav, id)] as const)).then(
      (entries) => {
        if (live)
          setResult(new Map(entries.filter((e): e is [string, SharedAccess] => e[1] !== null)));
      },
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nav, key, trigger, tick]);
  return result;
}
