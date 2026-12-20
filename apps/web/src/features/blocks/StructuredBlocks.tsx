import {
  embedFor,
  type ChecklistItem,
  hostOf,
  normalizeUrlInput,
  parseSafeUrl,
  uuidv7,
  youtubeVideo,
} from '@omnory/domain';
import { Button, IconButton } from '@omnory/ui';
import { ArrowUpRight, Globe, Plus, X } from 'lucide-react';
import { type KeyboardEvent, useEffect, useRef, useState, useMemo } from 'react';
import { useFieldPresence } from '../presence/fields';
import { LiveInput } from '../presence/LiveInput';
import { useActions } from '../../app/ActionsContext';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { YoutubePlayer } from './YoutubePlayer';
import { EmbedPlayer } from './EmbedPlayer';
import type { BlockProps } from './BlockContent';

function useExit(surface: string) {
  const actions = useActions();
  return () => (surface === 'focus' ? useUi.getState().closeDialog() : actions.stopEditing());
}

function onEscape(exit: () => void) {
  return (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      exit();
    }
  };
}

export function LinkBlock({ block, editing, surface }: BlockProps<'link'>) {
  const t = useT();
  const actions = useActions();
  const exit = useExit(surface);
  const { content } = block;
  const [url, setUrl] = useState(content.url);
  const urlValid = url.trim() === '' || normalizeUrlInput(url) !== null;
  const safe = parseSafeUrl(content.url);
  const video = youtubeVideo(content.url);
  const showVideo = video !== null && content.presentation !== 'link';
  const embed = video ? null : embedFor(content.url);
  const update = (patch: Partial<typeof content>) =>
    actions.updateContent(block.id, { ...content, ...patch });

  if (editing) {
    return (
      <div className="block-body block-link editing" onKeyDown={onEscape(exit)}>
        <label className="ui-field">
          <span className="ui-label">{t('block.linkUrl')}</span>
          <input
            className="ui-input"
            autoFocus
            inputMode="url"
            value={url}
            aria-invalid={!urlValid}
            placeholder="https://"
            onChange={(e) => {
              setUrl(e.target.value);
              const normalized = normalizeUrlInput(e.target.value);
              if (normalized) update({ url: normalized });
              else if (e.target.value.trim() === '') update({ url: '' });
            }}
          />
          {!urlValid && <span className="ui-error">{t('block.invalidUrl')}</span>}
        </label>
        {video && (
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={showVideo}
              onChange={(e) => update({ presentation: e.target.checked ? 'video' : 'link' })}
            />
            {t('youtube.showVideo')}
          </label>
        )}
        <label className="ui-field">
          <span className="ui-label">{t('block.linkTitle')}</span>
          <input
            className="ui-input"
            value={content.title}
            onChange={(e) => update({ title: e.target.value })}
          />
        </label>
        <label className="ui-field">
          <span className="ui-label">{t('block.linkNote')}</span>
          <textarea
            className="ui-textarea"
            rows={2}
            value={content.note}
            onChange={(e) => update({ note: e.target.value })}
          />
        </label>
        {video && showVideo && (
          <YoutubePlayer key={content.url} video={video} title={content.title} blockId={block.id} />
        )}
        {surface === 'canvas' && (
          <div className="settings-actions">
            <Button size="sm" variant="ghost" onClick={exit}>
              {t('common.done')}
            </Button>
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="block-body block-link">
      <div className="link-host">
        <Globe size={13} aria-hidden="true" />
        <span>{safe ? hostOf(content.url) : content.url || '—'}</span>
      </div>
      <strong className="link-title">
        {content.title ||
          (safe ? safe.pathname.replace(/\/$/, '') || hostOf(content.url) : t('kinds.link'))}
      </strong>
      {content.note && <p className="link-note">{content.note}</p>}
      {embed && surface !== 'preview' && content.presentation !== 'link' && (
        <EmbedPlayer key={content.url} embed={embed} url={content.url} title={content.title} />
      )}
      {video && surface !== 'preview' && (
        <>
          <div className="settings-actions">
            <Button
              size="sm"
              variant="ghost"
              data-interactive
              disabled={block.locked}
              onClick={() => update({ presentation: showVideo ? 'link' : 'video' })}
            >
              {t(showVideo ? 'youtube.linkOnly' : 'youtube.showVideo')}
            </Button>
          </div>
          {showVideo && (
            <YoutubePlayer
              key={content.url}
              video={video}
              title={content.title}
              blockId={block.id}
            />
          )}
        </>
      )}
      {safe && surface !== 'preview' && (
        <Button
          size="sm"
          variant="ghost"
          icon={<ArrowUpRight size={14} aria-hidden="true" />}
          data-interactive
          onClick={() => void actions.openLink(content.url)}
        >
          {t('block.openLink')}
        </Button>
      )}
    </div>
  );
}

export function ChecklistBlock({ block, editing, surface }: BlockProps<'checklist'>) {
  const t = useT();
  const actions = useActions();
  const exit = useExit(surface);
  const { content } = block;
  const presence = useFieldPresence(block.id);
  const focusNext = useRef<string | null>(null);
  const refs = useRef(new Map<string, HTMLInputElement>());
  const done = content.items.filter((i) => i.done).length;
  const startOn = useMemo(() => {
    const last = content.items.at(-1);
    return editing && last?.text === '' ? last.id : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  useEffect(() => {
    if (focusNext.current) {
      refs.current.get(focusNext.current)?.focus();
      focusNext.current = null;
    }
  });

  const setItems = (items: ChecklistItem[], key?: string) =>
    actions.updateContent(block.id, { ...content, items }, key);
  const toggle = (id: string) =>
    setItems(
      content.items.map((i) => (i.id === id ? { ...i, done: !i.done } : i)),
      `toggle:${block.id}`,
    );

  return (
    <div className="block-body block-checklist" onKeyDown={editing ? onEscape(exit) : undefined}>
      <div className="checklist-head" {...presence.mark('title')}>
        {editing ? (
          <LiveInput
            className="checklist-title-input"
            value={content.title}
            {...presence.track('title')}
            placeholder={t('block.checklistTitle')}
            aria-label={t('block.checklistTitle')}
            onChange={(e) => actions.updateContent(block.id, { ...content, title: e.target.value })}
          />
        ) : (
          content.title && <strong>{content.title}</strong>
        )}
        {presence.carets('title')}
        {content.items.length > 0 && (
          <span
            className="checklist-progress"
            aria-label={t('block.progress', { done, total: content.items.length })}
          >
            <span style={{ width: `${(done / content.items.length) * 100}%` }} />
          </span>
        )}
      </div>
      <ul>
        {content.items.map((item, index) => (
          <li
            key={item.id}
            data-done={item.done || undefined}
            {...presence.mark(`item:${item.id}`)}
          >
            <label className="check" data-interactive>
              <input
                type="checkbox"
                checked={item.done}
                disabled={surface === 'preview'}
                onChange={() => toggle(item.id)}
                aria-label={item.text || t('block.newItem')}
              />
              <span aria-hidden="true" />
            </label>
            {editing ? (
              <>
                <LiveInput
                  ref={(el) => {
                    if (el) refs.current.set(item.id, el);
                    else refs.current.delete(item.id);
                  }}
                  className="checklist-input"
                  {...presence.track(`item:${item.id}`)}
                  value={item.text}
                  placeholder={t('block.newItem')}
                  autoFocus={item.id === startOn}
                  onChange={(e) =>
                    setItems(
                      content.items.map((i) =>
                        i.id === item.id ? { ...i, text: e.target.value } : i,
                      ),
                    )
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      const next = { id: uuidv7(), text: '', done: false };
                      focusNext.current = next.id;
                      setItems([
                        ...content.items.slice(0, index + 1),
                        next,
                        ...content.items.slice(index + 1),
                      ]);
                    } else if (
                      e.key === 'Backspace' &&
                      item.text === '' &&
                      content.items.length > 1
                    ) {
                      e.preventDefault();
                      focusNext.current = content.items[Math.max(0, index - 1)]!.id;
                      setItems(content.items.filter((i) => i.id !== item.id));
                    } else if (e.key === 'ArrowDown' && content.items[index + 1]) {
                      refs.current.get(content.items[index + 1]!.id)?.focus();
                    } else if (e.key === 'ArrowUp' && index > 0) {
                      refs.current.get(content.items[index - 1]!.id)?.focus();
                    }
                  }}
                />
                {presence.carets(`item:${item.id}`)}
                <IconButton
                  label={t('block.removeItem')}
                  icon={<X size={12} />}
                  size="sm"
                  onClick={() => setItems(content.items.filter((i) => i.id !== item.id))}
                />
              </>
            ) : (
              <span className="checklist-text">{item.text || ' '}</span>
            )}
          </li>
        ))}
      </ul>
      {editing && (
        <Button
          size="sm"
          variant="ghost"
          icon={<Plus size={13} aria-hidden="true" />}
          onClick={() => {
            const next = { id: uuidv7(), text: '', done: false };
            focusNext.current = next.id;
            setItems([...content.items, next]);
          }}
        >
          {t('block.addItem')}
        </Button>
      )}
    </div>
  );
}

export { TableBlock } from './TableBlock';
