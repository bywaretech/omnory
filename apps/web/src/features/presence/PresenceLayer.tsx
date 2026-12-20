import type { BlockId } from '@omnory/domain';
import { useSyncExternalStore } from 'react';
import { useServices } from '../../app/services';
import { useT } from '../../i18n';
import { CursorArrow } from './CursorArrow';
import { usePresence } from './store';

export function PresenceLayer() {
  const t = useT();
  const { store } = useServices();
  const peers = usePresence((s) => s.peers);
  useSyncExternalStore(store.subscribe, () => store.getState().revision);
  const moving = usePresence((s) => s.moving);
  if (peers.size === 0) return null;
  const { placements, blocks } = store.getState();

  return (
    <div className="presence-layer" aria-hidden="true">
      {[...peers.values()].map((peer) => {
        const name = peer.name || t('presence.guest');
        const marked = new Set([
          ...(peer.editing ? [peer.editing] : []),
          ...peer.selection,
          ...(peer.drag ?? []).map((rect) => rect.id),
        ]);
        return (
          <div key={peer.id} style={{ color: peer.color }}>
            {[...marked].map((id) => {
              const placement = placements.get(id as BlockId);
              if (!placement || blocks.get(id as BlockId)?.deletedAt !== null) return null;
              const rect = moving.get(id)?.rect ?? placement;
              return (
                <div
                  key={id}
                  className="presence-outline"
                  data-editing={peer.editing === id || undefined}
                  data-peer={name}
                  style={{
                    transform: `translate(${rect.x}px, ${rect.y}px)`,
                    width: rect.w,
                    height: rect.h,
                  }}
                >
                  <span className="presence-tag" style={{ background: peer.color }}>
                    {name}
                  </span>
                </div>
              );
            })}
            {peer.cursor && (
              <div
                className="presence-cursor"
                data-peer={name}
                style={{
                  transform: `translate(${peer.cursor.x}px, ${peer.cursor.y}px) scale(var(--inv-zoom, 1))`,
                }}
              >
                <CursorArrow />
                <span className="presence-tag" style={{ background: peer.color }}>
                  {name}
                </span>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
