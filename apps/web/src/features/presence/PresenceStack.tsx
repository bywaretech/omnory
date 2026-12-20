import type { BlockId } from '@omnory/domain';
import { centerOn } from '@omnory/workspace';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useServices } from '../../app/services';
import { useT } from '../../i18n';
import { cameraStore } from '../../state/camera';
import { useUi } from '../../state/ui';
import { Avatar } from '../account/avatar';
import { type Person, people, rosterKey, usePresence } from './store';

const VISIBLE = 4;

export function PresenceStack({ canJump = true }: { canJump?: boolean }) {
  const t = useT();
  const services = useServices();
  usePresence((s) => rosterKey(s.peers));
  const following = usePresence((s) => s.following);
  const account = useSyncExternalStore(services.account.subscribe, services.account.getState);
  const profile =
    account.phase === 'signed-in' || account.phase === 'offline'
      ? account.account?.profile
      : undefined;
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const others = people(usePresence.getState().peers);
  const names = others.map((person) => person.peer.name || t('presence.guest')).join('\u0000');
  const previous = useRef(new Set<string>());

  useEffect(() => {
    const current = new Set(names ? names.split('\u0000') : []);
    for (const joined of current)
      if (!previous.current.has(joined))
        useUi.getState().announce(t('presence.joined', { name: joined }));
    for (const left of previous.current)
      if (!current.has(left)) useUi.getState().announce(t('presence.left', { name: left }));
    previous.current = current;
  }, [names, t]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setOpen(false);
    };
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('keydown', escape, true);
    return () => {
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('keydown', escape, true);
    };
  }, [open]);

  if (others.length === 0) return null;

  const name = (person: Person) => person.peer.name || t('presence.guest');
  const status = ({ peer }: Person) =>
    peer.editing ? t('presence.editing') : t(`presence.${peer.role}`);
  const follow = (person: Person) => {
    const next = following === person.key ? null : person.key;
    if (next) useUi.getState().setView('canvas');
    usePresence.setState({ following: next });
    setOpen(false);
  };
  const goTo = ({ peer: shown }: Person) => {
    if (!canJump) return;
    const peer = usePresence.getState().peers.get(shown.id) ?? shown;
    const target = peer.editing ?? peer.selection[0];
    const placement = target
      ? services.store.getState().placements.get(target as BlockId)
      : undefined;
    const point =
      peer.cursor ??
      (placement
        ? { x: placement.x + placement.w / 2, y: placement.y + placement.h / 2 }
        : peer.view);
    setOpen(false);
    if (!point) return;
    useUi.getState().setView('canvas');
    cameraStore.travel(centerOn(cameraStore.camera, point, cameraStore.viewport));
  };

  return (
    <div className="presence-stack" ref={root}>
      <button
        type="button"
        className="presence-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={t('presence.open', { count: others.length })}
        onClick={() => setOpen(!open)}
      >
        {others.slice(0, VISIBLE).map((person) => (
          <span
            key={person.key}
            className="presence-face"
            style={{ borderColor: person.peer.color }}
            title={name(person)}
          >
            <Avatar value={person.peer.avatar} name={name(person)} fallbackKey={person.key} />
          </span>
        ))}
        {others.length > VISIBLE && (
          <span className="presence-more">+{others.length - VISIBLE}</span>
        )}
      </button>
      {open && (
        <div className="presence-panel" role="dialog" aria-label={t('presence.title')}>
          <h2>{t('presence.title')}</h2>
          <ul>
            <li className="presence-person">
              <span className="presence-face">
                <Avatar
                  value={profile?.avatar}
                  name={profile?.name}
                  fallbackKey={'email' in account ? account.email : 'self'}
                />
              </span>
              <span className="presence-text">
                <strong>{profile?.name || t('presence.you')}</strong>
                <small>{t('presence.you')}</small>
              </span>
            </li>
            {others.map((person) => (
              <li key={person.key} className="presence-row">
                <button
                  type="button"
                  className="presence-person"
                  title={canJump ? t('presence.goTo', { name: name(person) }) : name(person)}
                  disabled={!canJump}
                  onClick={() => goTo(person)}
                >
                  <span className="presence-face" style={{ borderColor: person.peer.color }}>
                    <Avatar
                      value={person.peer.avatar}
                      name={name(person)}
                      fallbackKey={person.key}
                    />
                  </span>
                  <span className="presence-text">
                    <strong>{name(person)}</strong>
                    <small>{status(person)}</small>
                  </span>
                </button>
                {canJump && (
                  <button
                    type="button"
                    className="presence-follow-toggle"
                    aria-pressed={following === person.key}
                    aria-label={t('presence.follow', { name: name(person) })}
                    onClick={() => follow(person)}
                  >
                    {t(following === person.key ? 'presence.stop' : 'presence.followShort')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
