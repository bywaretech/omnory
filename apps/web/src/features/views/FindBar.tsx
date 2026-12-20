import type { Editor, FindRange } from '@omnory/editors';
import { loadFind } from '@omnory/editors';
import { IconButton } from '@omnory/ui';
import { CaseSensitive, ChevronDown, ChevronUp, Replace, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';

type FindModule = Awaited<ReturnType<typeof loadFind>>;

export function FindBar({
  editor,
  onClose,
  readOnly,
}: {
  editor: Editor;
  onClose: () => void;
  readOnly: boolean;
}) {
  const t = useT();
  const [mod, setMod] = useState<FindModule | null>(null);
  const [term, setTerm] = useState(() => {
    const { from, to, empty } = editor.state.selection;
    return empty ? '' : editor.state.doc.textBetween(from, to, ' ').slice(0, 200);
  });
  const [replacement, setReplacement] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const [current, setCurrent] = useState(0);
  const [ranges, setRanges] = useState<FindRange[]>([]);
  const [showReplace, setShowReplace] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let alive = true;
    void loadFind().then((m) => alive && setMod(m));
    return () => {
      alive = false;
    };
  }, []);

  const refresh = useCallback(
    (index: number) => {
      if (!mod || editor.isDestroyed) return;
      const found = mod.setFind(editor, { term, matchCase, current: index });
      const safe = found.length === 0 ? 0 : ((index % found.length) + found.length) % found.length;
      if (safe !== index) mod.setFind(editor, { term, matchCase, current: safe });
      setRanges(found);
      setCurrent(safe);
      mod.revealMatch(editor, found[safe]);
    },
    [mod, editor, term, matchCase],
  );

  useEffect(() => refresh(0), [refresh]);

  useEffect(() => {
    if (!mod) return;
    const onUpdate = () => setRanges(mod.findRanges(editor.state.doc, term, matchCase));
    editor.on('update', onUpdate);
    return () => {
      editor.off('update', onUpdate);
    };
  }, [mod, editor, term, matchCase]);

  useEffect(
    () => () => {
      if (mod && !editor.isDestroyed)
        mod.setFind(editor, { term: '', matchCase: false, current: 0 });
    },
    [mod, editor],
  );

  useEffect(() => input.current?.select(), []);

  const replaceOne = () => {
    if (!mod || readOnly || ranges.length === 0) return;
    mod.replaceMatches(editor, [ranges[current]!], replacement);
    refresh(current);
  };
  const replaceAll = () => {
    if (!mod || readOnly || ranges.length === 0) return;
    const count = mod.replaceMatches(editor, ranges, replacement);
    useUi.getState().announce(t('daily.find.replaced', { count }));
    useUi
      .getState()
      .toast({ message: t('daily.find.replaced', { count }), tone: 'success', duration: 2500 });
    refresh(0);
  };

  return (
    <div
      className="find-bar"
      role="search"
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') {
          e.preventDefault();
          onClose();
        }
      }}
    >
      <div className="find-row">
        {!readOnly && (
          <IconButton
            size="sm"
            label={t('daily.find.replace')}
            icon={<Replace size={14} />}
            pressed={showReplace}
            onClick={() => setShowReplace((v) => !v)}
          />
        )}
        <input
          ref={input}
          className="find-input"
          value={term}
          autoFocus
          placeholder={t('daily.find.find')}
          aria-label={t('daily.find.find')}
          onChange={(e) => setTerm(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              refresh(current + (e.shiftKey ? -1 : 1));
            }
          }}
        />
        <span className="find-count" aria-live="polite">
          {term
            ? ranges.length
              ? t('daily.find.count', { current: current + 1, total: ranges.length })
              : t('daily.find.none')
            : ''}
        </span>
        <IconButton
          size="sm"
          label={t('daily.find.matchCase')}
          icon={<CaseSensitive size={15} />}
          pressed={matchCase}
          onClick={() => setMatchCase((v) => !v)}
        />
        <IconButton
          size="sm"
          label={t('daily.find.previous')}
          icon={<ChevronUp size={15} />}
          disabled={ranges.length === 0}
          onClick={() => refresh(current - 1)}
        />
        <IconButton
          size="sm"
          label={t('daily.find.next')}
          icon={<ChevronDown size={15} />}
          disabled={ranges.length === 0}
          onClick={() => refresh(current + 1)}
        />
        <IconButton
          size="sm"
          label={t('daily.find.close')}
          icon={<X size={15} />}
          onClick={onClose}
        />
      </div>
      {showReplace && !readOnly && (
        <div className="find-row">
          <input
            className="find-input"
            value={replacement}
            placeholder={t('daily.find.replace')}
            aria-label={t('daily.find.replace')}
            onChange={(e) => setReplacement(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (e.metaKey || e.ctrlKey) replaceAll();
                else replaceOne();
              }
            }}
          />
          <button
            type="button"
            className="find-action"
            disabled={!ranges.length}
            onClick={replaceOne}
          >
            {t('daily.find.replaceOne')}
          </button>
          <button
            type="button"
            className="find-action"
            disabled={!ranges.length}
            onClick={replaceAll}
          >
            {t('daily.find.replaceAll')}
          </button>
        </div>
      )}
    </div>
  );
}
