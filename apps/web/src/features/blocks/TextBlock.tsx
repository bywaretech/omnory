import { tr } from '../../app/tr';
import { extractYoutubeUrl, richToPlainText, type RichNode, youtubeVideo } from '@omnory/domain';
import { type Editor, RichTextEditor, RichTextView, toggleTaskAt } from '@omnory/editors';
import { FindBar } from '../views/FindBar';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useActions } from '../../app/ActionsContext';
import { keyBuffer } from '../../app/keyBuffer';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { extractHashtags } from '../images/annotations';
import { AppGlyph } from '../miniapps/identity';
import { useCollab } from '../presence/useCollab';
import { textStats } from '../miniapps/runtime/text-operations';
import type { BlockProps } from './BlockContent';
import { FormatBar } from './FormatBar';
import { useWikiHandlers, useWikiSource } from '../references/useWikiSource';
import { YoutubePlayer } from './YoutubePlayer';

interface RichEditorChain {
  focus: (position?: 'end') => RichEditorChain;
  splitBlock: () => RichEditorChain;
  insertContent: (value: string) => RichEditorChain;
  run: () => boolean;
}
interface RichEditorHandle {
  chain: () => RichEditorChain;
  isDestroyed?: boolean;
  view?: { dom: HTMLElement; focus: () => void };
}

function claimFocus(editor: RichEditorHandle, tries = 12) {
  const step = (left: number) => {
    const view = editor.view;
    if (editor.isDestroyed || !view) return;
    const active = document.activeElement;
    const stuck = !active || active === document.body || active.classList.contains('key-capture');
    if (!stuck) return;
    if (view.dom.isConnected) view.focus();
    if (left > 0) requestAnimationFrame(() => step(left - 1));
  };
  step(tries);
}

export function TextBlock({ block, editing, surface }: BlockProps<'text'>) {
  const actions = useActions();
  const t = useT();
  const collab = useCollab(block, editing);
  const [editor, setEditor] = useState<unknown>(null);
  const detach = useRef<(() => void) | null>(null);
  const commit = useRef<(doc: RichNode) => void>(() => undefined);
  const onEditor = useCallback(
    (instance: unknown) => {
      setEditor(instance);
      detach.current?.();
      detach.current = null;
      if (!instance) return;
      const typed = instance as RichEditorHandle;
      detach.current = keyBuffer.attach((text) => {
        const chain = typed.chain().focus('end');
        text.split('\n').forEach((line, i) => {
          if (i > 0) chain.splitBlock();
          if (line) chain.insertContent(line);
        });
        chain.run();
        commit.current((instance as { getJSON: () => RichNode }).getJSON());
        claimFocus(typed);
      });
      if (surface !== 'preview') {
        typed.chain().focus('end').run();
        claimFocus(typed);
      }
    },
    [surface],
  );
  useEffect(() => () => detach.current?.(), []);
  const onChange = useCallback(
    (doc: RichNode) => actions.updateContent(block.id, { ...block.content, doc }),
    [actions, block.id, block.content],
  );
  commit.current = onChange;
  const onExit = useCallback(
    () => (surface === 'focus' ? useUi.getState().closeDialog() : actions.stopEditing()),
    [actions, surface],
  );
  const activeTags = useUi((s) => s.facets.tags);
  const [findOpen, setFindOpen] = useState(false);
  const wikiHandlers = useWikiHandlers();
  const wiki = useWikiSource(block.id);
  const onSelection = useCallback(
    (text: string) => useUi.getState().setEditSelectionText(text),
    [],
  );
  const view = (
    <RichTextView
      doc={block.content.doc}
      handlers={
        surface === 'preview'
          ? { resolveBlock: wikiHandlers.resolveBlock }
          : {
              ...wikiHandlers,
              onToggleTask: (path) =>
                actions.updateContent(
                  block.id,
                  { ...block.content, doc: toggleTaskAt(block.content.doc, path) },
                  `task:${block.id}`,
                ),
              onOpenLink: (href) => void actions.openLink(href),
            }
      }
    />
  );
  if (!editing && surface === 'canvas' && block.content.presentation === 'writer') {
    const plain = richToPlainText(block.content.doc);
    const stats = textStats(plain);
    return (
      <div className="writer-card">
        <div className="writer-card-header">
          <div className="writer-card-label">
            <AppGlyph id="writer" small />
            <span>Writer</span>
          </div>
          {stats.words > 0 && (
            <span className="writer-card-count">
              {stats.words} {stats.words === 1 ? 'palavra' : 'palavras'}
            </span>
          )}
        </div>
        <div className="writer-card-page">
          {view}
          {!plain.trim() && (
            <span className="writer-card-empty">{tr('tools.aSpaceForYourIdeas')}</span>
          )}
        </div>
        <div className="writer-card-footer">
          <span className="writer-card-hint">{tr('tools.doubleClickToOpen')}</span>
          <button
            type="button"
            className="writer-card-open"
            onClick={(e) => {
              e.stopPropagation();
              useUi.getState().openDialog({ type: 'focus', id: block.id });
            }}
          >
            {tr('tools.open')}
          </button>
        </div>
      </div>
    );
  }
  if (!editing) {
    const plain = richToPlainText(block.content.doc);
    const tags = surface === 'canvas' ? extractHashtags(plain) : [];
    const ytUrl = surface !== 'preview' ? extractYoutubeUrl(plain) : null;
    const ytVideo = ytUrl ? youtubeVideo(ytUrl) : null;
    return (
      <div className="block-body block-text">
        {view}
        {ytVideo && (
          <YoutubePlayer
            key={ytVideo.id}
            video={ytVideo}
            title={plain.split('\n')[0]?.slice(0, 80) ?? ''}
            blockId={block.id}
          />
        )}
        {tags.length > 0 && (
          <div className="note-tags" aria-label={t('cards.tags')}>
            {tags.map((tag) => (
              <button
                key={tag}
                type="button"
                className="note-tag"
                aria-pressed={activeTags.includes(tag)}
                title={t('daily.tags.filterBy', { tag })}
                onClick={(e) => {
                  e.stopPropagation();
                  useUi.getState().toggleTag(tag);
                }}
              >
                #{tag}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }
  return (
    <div
      className="block-body block-text"
      data-find={findOpen || undefined}
      onKeyDownCapture={(event) => {
        if (
          surface === 'focus' &&
          (event.metaKey || event.ctrlKey) &&
          !event.altKey &&
          event.key.toLowerCase() === 'f'
        ) {
          event.preventDefault();
          event.stopPropagation();
          setFindOpen(true);
        }
      }}
      onMouseDown={(event) => {
        if (
          !editor ||
          (event.target as HTMLElement).closest('.ProseMirror, .format-bar, .find-bar')
        )
          return;
        event.preventDefault();
        (editor as RichEditorHandle).chain().focus('end').run();
      }}
    >
      {editor !== null && findOpen && (
        <FindBar
          editor={editor as Editor}
          readOnly={block.locked}
          onClose={() => {
            setFindOpen(false);
            (editor as RichEditorHandle).chain().focus().run();
          }}
        />
      )}
      {editor !== null && <FormatBar editor={editor} floating={surface === 'canvas'} />}
      <Suspense fallback={view}>
        <RichTextEditor
          key={collab?.key ?? 'solo'}
          collab={collab}
          doc={block.content.doc}
          label={t('kinds.text')}
          placeholder={t('block.placeholder')}
          onChange={onChange}
          onExit={onExit}
          onSelectionText={onSelection}
          onEditor={onEditor}
          autoFocus={false}
          wiki={wiki}
        />
      </Suspense>
    </div>
  );
}
