import { PdfTools } from '../miniapps/PdfTools';
import { Button, Callout, Dialog, IconButton } from '@omnory/ui';
import type { BlockId } from '@omnory/domain';
import { ChevronLeft, ChevronRight, Crosshair, Download, RotateCw } from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useActions } from '../../app/ActionsContext';
import { useDoc, useServices } from '../../app/services';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { downloadAsset } from '../blocks/MediaBlocks';
import { pdfMatchingPages } from './find';
import { PdfPage } from './PdfPage';
import { usePdfDocument } from './usePdfDocument';
export default function PdfReader({
  id,
  initialPage = 1,
  initialQuery = '',
}: {
  id: BlockId;
  initialPage?: number;
  initialQuery?: string;
}) {
  const t = useT(),
    services = useServices(),
    actions = useActions();
  const block = useDoc((s) => s.blocks.get(id));
  const file = block?.content.kind === 'file' ? block.content : null;
  const pdf = usePdfDocument(services, file?.assetId ?? ('' as never));
  const count = pdf.doc?.numPages ?? 0;
  const [page, setPage] = useState(Math.max(1, Math.floor(initialPage)));
  const current = count ? Math.min(count, page) : page;
  const [input, setInput] = useState(String(current));
  const [zoom, setZoom] = useState<'fit' | number>('fit');
  const [rotation, setRotation] = useState(0);
  const [password, setPassword] = useState('');
  const [query, setQuery] = useState(initialQuery);
  const deferred = useDeferredValue(query);
  const matches = useMemo(
    () => pdfMatchingPages(file?.text ?? null, deferred),
    [file?.text, deferred],
  );
  const [selection, setSelection] = useState('');
  const [saveError, setSaveError] = useState(false);
  const [saving, setSaving] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const close = () => useUi.getState().closeDialog();
  useEffect(() => {
    setInput(String(current));
    setSelection('');
  }, [current, zoom, rotation]);
  useEffect(() => {
    const update = () => {
      const selected = document.getSelection();
      setSelection(
        selected?.anchorNode &&
          selected.focusNode &&
          body.current?.contains(selected.anchorNode) &&
          body.current.contains(selected.focusNode)
          ? selected.toString()
          : '',
      );
    };
    document.addEventListener('selectionchange', update);
    return () => document.removeEventListener('selectionchange', update);
  }, []);
  const go = (n: number) => {
    setPage(Math.max(1, Math.min(count, n)));
    setInput(String(Math.max(1, Math.min(count, n))));
  };
  const search = (direction: number) => {
    if (!matches.length) return;
    go(
      direction > 0
        ? (matches.find((n) => n > current) ?? matches[0]!)
        : ([...matches].reverse().find((n) => n < current) ?? matches.at(-1)!),
    );
  };
  const saveSelection = async () => {
    if (!file || !selection || saving) return;
    setSaving(true);
    setSaveError(false);
    try {
      await services.platform.saveFile({
        suggestedName: `${file.name.replace(/\.pdf$/i, '')}-${current}.txt`,
        mime: 'text/plain;charset=utf-8',
        data: new TextEncoder().encode(selection),
      });
    } catch {
      setSaveError(true);
    } finally {
      if (!services.isClosed) setSaving(false);
    }
  };
  if (!file) return null;
  return (
    <Dialog
      open
      onClose={close}
      size="xl"
      className="pdf-reader"
      title={file.name}
      description={t('pdf.description')}
      footer={
        <>
          <Button
            icon={<Crosshair size={14} />}
            onClick={() => {
              close();
              actions.reveal(id);
            }}
          >
            {t('menu.reveal')}
          </Button>
          <Button
            disabled={!selection || saving}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => void saveSelection()}
          >
            {t('pdf.exportSelection')}
          </Button>
          <Button
            icon={<Download size={14} />}
            onClick={() =>
              void downloadAsset(services, file.assetId, file.name, file.mime).catch(() =>
                setSaveError(true),
              )
            }
          >
            {t('block.download')}
          </Button>
          <Button variant="primary" onClick={close}>
            {t('common.done')}
          </Button>
        </>
      }
    >
      <div className="ui-dialog-body pdf-reader-body" ref={body}>
        {saveError && <Callout tone="danger">{t('pdf.saveError')}</Callout>}
        {pdf.error && (
          <Callout tone="danger">
            {t(`pdf.errors.${pdf.error}`)}{' '}
            <Button size="sm" onClick={pdf.retry}>
              {t('common.retry')}
            </Button>
          </Callout>
        )}
        {pdf.password && (
          <form
            className="pdf-password"
            onSubmit={(e) => {
              e.preventDefault();
              pdf.password?.submit(password);
              setPassword('');
            }}
          >
            <p role={pdf.password.incorrect ? 'alert' : 'status'}>
              {t(pdf.password.incorrect ? 'pdf.wrongPassword' : 'pdf.passwordRequired')}
            </p>
            <label className="ui-field">
              <span className="ui-label">{t('pdf.password')}</span>
              <input
                className="ui-input"
                type="password"
                autoFocus
                autoComplete="off"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <Button variant="primary" type="submit" disabled={!password}>
              {t('pdf.unlock')}
            </Button>
          </form>
        )}
        {!pdf.doc && !pdf.error && !pdf.password && <p role="status">{t('pdf.loading')}</p>}
        {pdf.doc && (
          <>
            <PdfTools assetId={file.assetId} name={file.name} locked={Boolean(block?.locked)} />
            <div className="pdf-toolbar" role="group" aria-label={t('pdf.navigation')}>
              <IconButton
                label={t('pdf.previous')}
                icon={<ChevronLeft size={16} />}
                disabled={current <= 1}
                onClick={() => go(current - 1)}
              />
              <form
                className="pdf-page-number"
                onSubmit={(e) => {
                  e.preventDefault();
                  const value = Number(input);
                  if (Number.isInteger(value) && value > 0) go(value);
                  else setInput(String(current));
                }}
              >
                <label className="sr-only" htmlFor="pdf-page-number">
                  {t('pdf.pageNumber')}
                </label>
                <input
                  id="pdf-page-number"
                  className="ui-input"
                  type="number"
                  min={1}
                  max={count}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                />
                <span>{t('pdf.of', { count })}</span>
              </form>
              <IconButton
                label={t('pdf.next')}
                icon={<ChevronRight size={16} />}
                disabled={current >= count}
                onClick={() => go(current + 1)}
              />
              <label className="pdf-zoom">
                <span className="sr-only">{t('pdf.zoom')}</span>
                <select
                  className="ui-select"
                  value={zoom}
                  onChange={(e) =>
                    setZoom(e.target.value === 'fit' ? 'fit' : Number(e.target.value))
                  }
                >
                  <option value="fit">{t('pdf.fit')}</option>
                  {[50, 75, 100, 125, 150, 200].map((n) => (
                    <option key={n} value={n}>
                      {n}%
                    </option>
                  ))}
                </select>
              </label>
              <IconButton
                label={t('pdf.rotate')}
                icon={<RotateCw size={15} />}
                onClick={() => setRotation((r) => (r + 90) % 360)}
              />
              <span className="pdf-current" role="status">
                {t('pdf.current', { page: current, count })}
              </span>
            </div>
            <form
              className="pdf-find"
              role="search"
              onSubmit={(e) => {
                e.preventDefault();
                search(1);
              }}
            >
              <label className="sr-only" htmlFor="pdf-find">
                {t('pdf.find')}
              </label>
              <input
                id="pdf-find"
                className="ui-input"
                type="search"
                placeholder={t('pdf.find')}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <IconButton
                label={t('pdf.previousMatch')}
                icon={<ChevronLeft size={14} />}
                disabled={!matches.length}
                onClick={() => search(-1)}
              />
              <IconButton
                label={t('pdf.nextMatch')}
                icon={<ChevronRight size={14} />}
                disabled={!matches.length}
                onClick={() => search(1)}
              />
              <span role="status">
                {query.trim()
                  ? t(matches.length === 1 ? 'pdf.matchOne' : 'pdf.matches', {
                      count: matches.length,
                    })
                  : t('pdf.searchReady')}
              </span>
            </form>
            <p className="ui-hint pdf-find-hint">{t('pdf.findHint')}</p>
            {file.pdf && file.pdf.indexedPages < file.pdf.pages && (
              <Callout tone="warning">
                {t('pdf.coverage', { count: file.pdf.indexedPages, total: file.pdf.pages })}
              </Callout>
            )}
            <PdfPage
              key={`${file.assetId}:${current}`}
              doc={pdf.doc}
              number={current}
              zoom={zoom}
              rotation={rotation}
              ocrText={(file.text?.split('\f')[current - 1] ?? '').slice(0, 300000)}
            />
          </>
        )}
      </div>
    </Dialog>
  );
}
