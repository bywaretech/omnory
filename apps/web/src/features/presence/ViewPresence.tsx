import { useEffect, useRef } from 'react';
import { useT } from '../../i18n';
import { CursorArrow } from './CursorArrow';
import { type ItemView, localPresence } from './local';
import { usePresence } from './store';

const SCROLLERS = '.list-scroll, .gallery-scroll, .timeline-scroll';
const share = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 1000) / 1000;

export function ViewPresence({ view }: { view: ItemView }) {
  const t = useT();
  const peers = usePresence((s) => s.peers);
  const here = [...peers.values()].filter((peer) => peer.pin?.view === view);
  const arrows = useRef(new Map<string, HTMLDivElement>());

  useEffect(() => {
    const move = (event: PointerEvent) => {
      const item =
        event.target instanceof Element
          ? event.target.closest<HTMLElement>('[data-presence-item]')
          : null;
      if (!item) return localPresence.set({ pin: null });
      const rect = item.getBoundingClientRect();
      localPresence.set({
        pin: {
          view,
          block: item.dataset['presenceItem']!,
          x: share((event.clientX - rect.left) / rect.width),
          y: share((event.clientY - rect.top) / rect.height),
        },
      });
    };
    const leave = () => localPresence.set({ pin: null });
    document.addEventListener('pointermove', move);
    document.documentElement.addEventListener('pointerleave', leave);
    return () => {
      document.removeEventListener('pointermove', move);
      document.documentElement.removeEventListener('pointerleave', leave);
      leave();
    };
  }, [view]);

  const active = here.length > 0;
  useEffect(() => {
    if (!active) return;
    let frame = 0;
    const follow = () => {
      for (const [id, arrow] of arrows.current) {
        const pin = usePresence.getState().peers.get(id)?.pin;
        const item = pin
          ? document.querySelector(`[data-presence-item="${CSS.escape(pin.block)}"]`)
          : null;
        const rect = item?.getBoundingClientRect();
        const clip = item?.closest(SCROLLERS)?.getBoundingClientRect();
        const x = rect && pin ? rect.left + pin.x * rect.width : 0;
        const y = rect && pin ? rect.top + pin.y * rect.height : 0;
        const visible = rect && clip && y >= clip.top && y <= clip.bottom;
        arrow.style.visibility = visible ? 'visible' : 'hidden';
        if (visible) arrow.style.transform = `translate(${x}px, ${y}px)`;
      }
      frame = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, [active]);

  return (
    <div className="presence-view-layer" aria-hidden="true">
      {here.map((peer) => {
        const name = peer.name || t('presence.guest');
        return (
          <div
            key={peer.id}
            ref={(node) => {
              if (node) arrows.current.set(peer.id, node);
              else arrows.current.delete(peer.id);
            }}
            className="presence-cursor"
            data-peer={name}
            style={{ color: peer.color, visibility: 'hidden' }}
          >
            <CursorArrow />
            <span className="presence-tag" style={{ background: peer.color }}>
              {name}
            </span>
          </div>
        );
      })}
    </div>
  );
}
