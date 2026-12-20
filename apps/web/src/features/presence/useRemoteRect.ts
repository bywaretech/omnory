import type { Placement } from '@omnory/domain';
import { useMemo, useRef } from 'react';
import { localPresence } from './local';
import { usePresence } from './store';

export function useRemoteRect(placement: Placement | undefined): Placement | undefined {
  const moving = usePresence((s) => (placement ? s.moving.get(placement.id) : undefined));
  const atDrop = useRef<Placement | null>(null);
  const shifted = useMemo(
    () => (placement && moving ? { ...placement, ...moving.rect, id: placement.id } : placement),
    [placement, moving],
  );
  if (!moving || !placement) {
    atDrop.current = null;
    return placement;
  }
  if (localPresence.get().drag?.some((rect) => rect.id === placement.id)) return placement;
  if (moving.dropped === null) atDrop.current = null;
  else {
    atDrop.current ??= placement;
    if (atDrop.current !== placement) return placement;
  }
  return shifted;
}
