import {
  type CSSProperties,
  type FocusEvent,
  type SyntheticEvent,
  useCallback,
  useEffect,
  useMemo,
} from 'react';
import { useT } from '../../i18n';
import { localPresence } from './local';
import { type FieldCaret, RemoteCarets } from './RemoteCarets';
import { usePresence } from './store';

type Row = [string, string, string, string, number | null, number | null];

interface Mark {
  names: string[];
  color: string;
  carets: FieldCaret[];
}

export function useFieldPresence(block: string) {
  const t = useT();
  const guest = t('presence.guest');
  const snapshot = usePresence((state) =>
    JSON.stringify(
      [...state.peers.values()]
        .filter((peer) => peer.field?.block === block)
        .map((peer): Row => {
          const { key, at, end } = peer.field!;
          return [key, peer.id, peer.name || guest, peer.color, at, end];
        }),
    ),
  );
  const marks = useMemo(() => {
    const byKey = new Map<string, Mark>();
    for (const [key, id, name, color, at, end] of JSON.parse(snapshot) as Row[]) {
      const mark = byKey.get(key) ?? { names: [], color, carets: [] };
      byKey.set(key, mark);
      if (!mark.names.includes(name)) mark.names.push(name);
      if (at !== null && end !== null) mark.carets.push({ id, color, at, end });
    }
    return byKey;
  }, [snapshot]);

  const report = useCallback(
    (input: HTMLInputElement) => {
      const key = input.dataset['field']?.slice(block.length + 1);
      if (!key) return;
      const [at, end] = [input.selectionStart, input.selectionEnd];
      const before = localPresence.get().field;
      if (before?.block === block && before.key === key && before.at === at && before.end === end)
        return;
      localPresence.set({ field: { block, key, at, end } });
    },
    [block],
  );

  const leave = useCallback(() => {
    if (localPresence.get().field?.block === block) localPresence.set({ field: null });
  }, [block]);
  useEffect(() => leave, [leave]);

  const sync = useCallback(() => {
    const active = document.activeElement;
    if (active instanceof HTMLInputElement && active.dataset['field']?.startsWith(`${block}|`))
      report(active);
  }, [block, report]);

  useEffect(sync);
  useEffect(() => {
    document.addEventListener('selectionchange', sync);
    return () => document.removeEventListener('selectionchange', sync);
  }, [sync]);

  const mark = (key: string) => {
    const found = marks.get(key);
    return found
      ? {
          'data-peer-field': found.names.join(', '),
          style: { '--peer': found.color } as CSSProperties,
        }
      : {};
  };

  const carets = (key: string) => {
    const found = marks.get(key);
    return found?.carets.length ? (
      <RemoteCarets field={`${block}|${key}`} carets={found.carets} />
    ) : null;
  };

  const select = (event: SyntheticEvent<HTMLInputElement>) => report(event.currentTarget);

  const track = (key: string) => ({
    'data-field': `${block}|${key}`,
    onFocus: select,
    onSelect: select,
    onKeyUp: select,
    onBlur: (event: FocusEvent<HTMLInputElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget)) leave();
    },
  });

  return { mark, track, carets };
}
