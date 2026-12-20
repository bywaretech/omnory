import { centerOn } from '@omnory/workspace';
import { useEffect, useSyncExternalStore } from 'react';
import { useT } from '../../i18n';
import { cameraStore } from '../../state/camera';
import { usePresence } from './store';

const MARGIN = 28;
const EASE = 0.28;

const clamp = (value: number, max: number) => Math.min(Math.max(value, MARGIN), max - MARGIN);

function useFollow() {
  const following = usePresence((s) => s.following);
  const view = usePresence((s) =>
    s.following
      ? [...s.peers.values()].find((p) => (p.user ?? p.id) === s.following)?.view
      : undefined,
  );
  const present = usePresence((s) =>
    s.following ? [...s.peers.values()].some((p) => (p.user ?? p.id) === s.following) : false,
  );

  useEffect(() => {
    if (following && !present) usePresence.setState({ following: null });
  }, [following, present]);

  useEffect(() => {
    if (!following) return;
    const stop = () => usePresence.setState({ following: null });
    const canvas = document.querySelector('.canvas');
    canvas?.addEventListener('pointerdown', stop);
    canvas?.addEventListener('wheel', stop, { passive: true });
    window.addEventListener('keydown', stop);
    return () => {
      canvas?.removeEventListener('pointerdown', stop);
      canvas?.removeEventListener('wheel', stop);
      window.removeEventListener('keydown', stop);
    };
  }, [following]);

  useEffect(() => {
    if (!view) return;
    let frame = 0;
    const step = () => {
      const { camera, viewport } = cameraStore;
      const zoom = camera.zoom + (view.zoom - camera.zoom) * EASE;
      const target = centerOn({ ...camera, zoom }, view, viewport);
      const x = camera.x + (target.x - camera.x) * EASE;
      const y = camera.y + (target.y - camera.y) * EASE;
      const settled =
        Math.abs(target.x - x) * zoom < 0.5 &&
        Math.abs(target.y - y) * zoom < 0.5 &&
        Math.abs(view.zoom - zoom) < 0.002;
      cameraStore.set(
        settled ? centerOn({ ...camera, zoom: view.zoom }, view, viewport) : { x, y, zoom },
      );
      if (!settled) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [view]);
}

export function PresenceEdges() {
  const t = useT();
  const peers = usePresence((s) => s.peers);
  const following = usePresence((s) => s.following);
  const camera = useSyncExternalStore(cameraStore.subscribe, () => cameraStore.camera);
  useFollow();
  if (peers.size === 0) return null;
  const { w, h } = cameraStore.viewport;
  const followed = [...peers.values()].find((p) => (p.user ?? p.id) === following);

  return (
    <>
      {[...peers.values()].map((peer) => {
        if (!peer.cursor) return null;
        const x = (peer.cursor.x - camera.x) * camera.zoom;
        const y = (peer.cursor.y - camera.y) * camera.zoom;
        if (x >= 0 && y >= 0 && x <= w && y <= h) return null;
        const name = peer.name || t('presence.guest');
        const angle = Math.atan2(y - clamp(y, h), x - clamp(x, w));
        return (
          <button
            key={peer.id}
            type="button"
            data-stop-canvas
            className="presence-edge"
            data-side={x > w / 2 ? 'right' : 'left'}
            style={{ left: clamp(x, w), top: clamp(y, h), background: peer.color }}
            title={t('presence.goTo', { name })}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() =>
              cameraStore.travel(centerOn(cameraStore.camera, peer.cursor!, cameraStore.viewport))
            }
          >
            <span aria-hidden="true" style={{ transform: `rotate(${angle}rad)` }}>
              ➜
            </span>
            <span className="presence-edge-name">{name}</span>
          </button>
        );
      })}
      {followed && (
        <div
          className="presence-follow"
          role="status"
          data-stop-canvas
          style={{ borderColor: followed.color }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <span>{t('presence.following', { name: followed.name || t('presence.guest') })}</span>
          <button type="button" onClick={() => usePresence.setState({ following: null })}>
            {t('presence.stop')}
          </button>
        </div>
      )}
    </>
  );
}
