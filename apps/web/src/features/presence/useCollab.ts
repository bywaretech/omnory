import type { Block } from '@omnory/domain';
import type { CollabBinding } from '@omnory/editors';
import { useMemo, useRef, useSyncExternalStore } from 'react';
import { useServices } from '../../app/services';

const idle = () => () => undefined;
const zero = () => 0;

export function useCollab(block: Block, editing: boolean): CollabBinding | null {
  const { sync } = useServices();
  const session = useSyncExternalStore(sync.subscribe, () => sync.session);
  const version = useSyncExternalStore(session?.subscribe ?? idle, session?.version ?? zero);
  const latest = useRef(block);
  latest.current = block;
  return useMemo(
    () => (editing && session ? session.binding(latest.current) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editing, session, version, block.id, block.content.kind],
  );
}
