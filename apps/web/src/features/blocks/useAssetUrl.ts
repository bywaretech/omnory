import type { AssetId } from '@omnory/domain';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useServices } from '../../app/services';

export function useAssetUrl(id: AssetId): { url: string | null; failed: boolean } {
  const { assets, sync } = useServices();
  const [state, setState] = useState<{ url: string | null; failed: boolean }>({
    url: null,
    failed: false,
  });
  const syncedAt = useSyncExternalStore(sync.subscribe, () => {
    const status = sync.getStatus();
    return status && 'lastSyncAt' in status ? (status.lastSyncAt ?? 0) : 0;
  });
  const retry = state.failed ? syncedAt : 0;
  useEffect(() => {
    let alive = true;
    void assets.acquireUrl(id).then((url) => {
      if (alive) setState({ url, failed: url === null });
    });
    return () => {
      alive = false;
      assets.releaseUrl(id);
    };
  }, [assets, id, retry]);
  return state;
}
