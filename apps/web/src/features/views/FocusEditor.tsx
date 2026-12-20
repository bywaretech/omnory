import { tr } from '../../app/tr';
import { contentTitle, richToPlainText } from '@omnory/domain';
import { AppGlyph, appIdentity } from '../miniapps/identity';
import { SaveStatus } from '../chrome/SaveStatus';
import type { BlockId } from '@omnory/domain';
import { Button, Dialog, IconButton } from '@omnory/ui';
import {
  Check,
  Crop,
  Crosshair,
  Maximize2,
  Minimize2,
  Network,
  Pencil,
  Wand2,
  X,
} from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useActions } from '../../app/ActionsContext';
import { useDoc, useServices } from '../../app/services';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { BlockContent } from '../blocks/BlockContent';
import { textStats } from '../miniapps/runtime/text-operations';
import { AppStatusBar } from '../miniapps/shell/app-status-bar';
import { ReferencesSection } from '../references/ReferencesSection';

import { isTextLikeFile } from '../capture/text-files';
import { isDocxFile } from '../docx/docx-mime';
import { isXlsxFile } from '../sheets/xlsx-parser';
import { isZipFile } from '../archive/zip';

const PdfReader = lazy(() => import('../pdf/PdfReader'));
const DocxReader = lazy(() => import('../docx/DocxReader'));
const TextFileReader = lazy(() => import('../blocks/TextFileReader'));
const XlsxReader = lazy(() => import('../sheets/XlsxReader'));
const ZipReader = lazy(() => import('../archive/ZipReader'));
export default function FocusEditor({
  id,
  page,
  query,
}: {
  id: BlockId;
  page?: number;
  query?: string;
}) {
  const readerKind = useDoc((s) => {
    const c = s.blocks.get(id)?.content;
    if (c?.kind !== 'file') return null;
    if (c.mime === 'application/pdf') return 'pdf';
    if (isDocxFile(c.mime, c.name)) return 'docx';
    if (isXlsxFile(c.mime, c.name)) return 'xlsx';
    if (isZipFile(c.mime, c.name)) return 'zip';
    if (isTextLikeFile(c.name, c.mime)) return 'textfile';
    return null;
  });
  if (readerKind === 'pdf') {
    return (
      <Suspense>
        <PdfReader key={id} id={id} initialPage={page} initialQuery={query} />
      </Suspense>
    );
  }
  if (readerKind === 'docx') {
    return (
      <Suspense>
        <DocxReader key={id} id={id} />
      </Suspense>
    );
  }
  if (readerKind === 'xlsx') {
    return (
      <Suspense>
        <XlsxReader key={id} id={id} />
      </Suspense>
    );
  }
  if (readerKind === 'zip') {
    return (
      <Suspense>
        <ZipReader key={id} id={id} />
      </Suspense>
    );
  }
  if (readerKind === 'textfile') {
    return (
      <Suspense>
        <TextFileReader key={id} id={id} />
      </Suspense>
    );
  }
  return <GenericFocusEditor id={id} />;
}
const INITIAL_FOCUS: Record<string, string> = {
  notepad: '.cm-content',
  sheets: '[data-cell="0:0"]',
  calculator: '.ma-calc-device',
};

function useInitialFocus(selector: string | undefined) {
  useEffect(() => {
    if (!selector) return;
    let frame = 0;
    let tries = 0;
    const attempt = () => {
      const dialog = document.querySelector<HTMLDialogElement>('dialog.app-window[open]');
      const target = dialog?.querySelector<HTMLElement>(selector);
      if (target) {
        const editing = dialog?.querySelector(
          '.cm-editor:focus-within, .ProseMirror:focus, input:focus, textarea:focus, select:focus',
        );
        if (!editing) target.focus();
        return;
      }
      if (++tries < 30) frame = requestAnimationFrame(attempt);
    };
    frame = requestAnimationFrame(attempt);
    return () => cancelAnimationFrame(frame);
  }, [selector]);
}

function GenericFocusEditor({ id }: { id: BlockId }) {
  const t = useT();
  const services = useServices();
  const actions = useActions();
  const block = useDoc((s) => s.blocks.get(id));
  const backlinks = useDoc((s) => {
    let n = 0;
    for (const b of s.blocks.values()) if (b.references?.includes(id)) n++;
    return n;
  });
  const connections = (block?.references?.length ?? 0) + backlinks;
  const [panel, setPanel] = useState(connections > 0);
  const [renaming, setRenaming] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [wideWriter, setWideWriter] = useState(false);

  const editable =
    block &&
    !block.locked &&
    block.deletedAt === null &&
    ['text', 'code', 'checklist', 'table', 'link'].includes(block.content.kind);

  useEffect(() => {
    if (!block || !editable) return;
    services.revisions.begin(block);
    useUi.getState().select([id]);
    return () => {
      services.store.sealCoalescing();
      void services.revisions.end(services.store.getState().blocks.get(id));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const appId = !block
    ? 'notepad'
    : block.content.kind === 'code'
      ? (block.content.miniApp?.id ?? 'notepad')
      : block.content.kind === 'text'
        ? 'writer'
        : block.content.kind;
  useInitialFocus(editable ? INITIAL_FOCUS[appId] : undefined);

  const writerStats = useMemo(() => {
    if (!block || block.content.kind !== 'text') return null;
    const stats = textStats(richToPlainText(block.content.doc));
    const minutes = Math.max(1, Math.ceil(stats.words / 200));
    return { ...stats, minutes };
  }, [block]);

  const close = () => useUi.getState().closeDialog();
  if (!block) return null;

  const isMiniApp = block.content.kind === 'code' && Boolean(block.content.miniApp);
  const title =
    block.content.kind === 'code' && block.content.miniApp
      ? block.content.miniApp.title
      : contentTitle(block.content) || tr('tools.untitled');

  const commitRename = () => {
    setRenaming(false);
    if (block.content.kind !== 'code' || !block.content.miniApp || block.locked) return;
    const next = titleDraft.trim().slice(0, 120);
    if (!next || next === block.content.miniApp.title) return;
    actions.updateContent(block.id, {
      ...block.content,
      filename: `${next}.json`,
      miniApp: { ...block.content.miniApp, title: next },
    });
  };

  return (
    <Dialog
      open
      onClose={close}
      size="lg"
      className={`focus-editor app-window app-window-${appId}${wideWriter ? ' is-writer-wide' : ''}`}
      labelledBy={`app-dialog-label-${id}`}
      headerActions={
        <div className="app-window-actions">
          <SaveStatus />
          {block.content.kind === 'image' && !block.locked && (
            <>
              <Button
                size="sm"
                icon={<Crop size={14} aria-hidden="true" />}
                onClick={() => useUi.getState().openDialog({ type: 'crop', id })}
              >
                {tr('tools.crop')}
              </Button>
              <Button
                size="sm"
                icon={<Wand2 size={14} aria-hidden="true" />}
                onClick={() => useUi.getState().openDialog({ type: 'transform', ids: [id] })}
              >
                {tr('tools.convertImage')}
              </Button>
            </>
          )}
          <button
            type="button"
            className="app-window-toggle"
            aria-pressed={panel}
            aria-controls={`app-connections-${id}`}
            title={tr('tools.referencesAndBacklinksForThisObject')}
            onClick={() => setPanel(!panel)}
          >
            <Network size={14} aria-hidden="true" />
            <span>{tr('tools.connections')}</span>
            {connections > 0 && <span className="app-window-count">{connections}</span>}
          </button>
          {block.deletedAt === null && (
            <IconButton
              label={t('menu.reveal')}
              icon={<Crosshair size={15} />}
              size="sm"
              onClick={() => {
                close();
                actions.reveal(id);
              }}
            />
          )}
          <Button size="sm" variant="primary" onClick={close}>
            {t('common.done')}
          </Button>
        </div>
      }
      title={
        <span className="focus-title app-window-title">
          <AppGlyph id={appId} small />
          <span className="app-window-label">{appIdentity(appId).label}</span>
          {isMiniApp && !block.locked ? (
            renaming ? (
              <span className="app-window-rename">
                <span className="app-window-divider" aria-hidden="true">
                  /
                </span>
                <input
                  autoFocus
                  className="app-window-rename-input"
                  aria-label={tr('tools.renameApp')}
                  maxLength={120}
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onBlur={commitRename}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitRename();
                    } else if (e.key === 'Escape') {
                      e.stopPropagation();
                      setRenaming(false);
                    }
                  }}
                />
                <button
                  type="button"
                  className="app-window-rename-ok"
                  aria-label={tr('tools.confirmName')}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={commitRename}
                >
                  <Check size={12} aria-hidden="true" />
                </button>
              </span>
            ) : (
              <>
                <span className="app-window-divider" aria-hidden="true">
                  /
                </span>
                <button
                  type="button"
                  className="app-window-filename app-window-rename-trigger"
                  title={tr('tools.clickToRename')}
                  onClick={() => {
                    setTitleDraft(title);
                    setRenaming(true);
                  }}
                >
                  <span>{title.slice(0, 80)}</span>
                  <Pencil size={11} aria-hidden="true" />
                </button>
              </>
            )
          ) : (
            title !== appIdentity(appId).label && (
              <>
                <span className="app-window-divider" aria-hidden="true">
                  /
                </span>
                <span className="app-window-filename">{title.slice(0, 80)}</span>
              </>
            )
          )}
        </span>
      }
    >
      <span className="sr-only" id={`app-dialog-label-${id}`}>
        {block.content.kind === 'code' && block.content.miniApp
          ? block.content.miniApp.title
          : t(`kinds.${block.content.kind}`)}
      </span>
      <div
        className="ui-dialog-body focus-body"
        data-kind={block.content.kind}
        data-panel={panel || undefined}
      >
        <div className="app-window-main">
          <BlockContent key={block.id} block={block} editing={Boolean(editable)} surface="focus" />
          {appId === 'writer' && writerStats && (
            <AppStatusBar
              start={
                <button
                  type="button"
                  className="ma-status-toggle"
                  aria-pressed={wideWriter}
                  onClick={() => setWideWriter(!wideWriter)}
                >
                  {wideWriter ? (
                    <Minimize2 size={12} aria-hidden="true" />
                  ) : (
                    <Maximize2 size={12} aria-hidden="true" />
                  )}
                  <span>{wideWriter ? tr('tools.narrowPage') : tr('tools.widePage')}</span>
                </button>
              }
              end={
                <>
                  <span>
                    {writerStats.words} {writerStats.words === 1 ? 'palavra' : 'palavras'}
                  </span>
                  <span>
                    {writerStats.characters.toLocaleString('pt-BR')} {tr('tools.characters')}
                  </span>
                  {writerStats.words > 0 && (
                    <span>
                      ~{writerStats.minutes} {tr('tools.minRead')}
                    </span>
                  )}
                </>
              }
            />
          )}
        </div>
        {panel && (
          <aside
            className="app-window-panel"
            id={`app-connections-${id}`}
            aria-label={tr('tools.connectionsForThisObject')}
          >
            <header>
              <strong>{tr('tools.connections')}</strong>
              <IconButton
                label={tr('tools.closeConnections')}
                icon={<X size={14} />}
                size="sm"
                onClick={() => setPanel(false)}
              />
            </header>
            <ReferencesSection key={`references:${block.id}`} block={block} surface="focus" />
          </aside>
        )}
      </div>
    </Dialog>
  );
}
