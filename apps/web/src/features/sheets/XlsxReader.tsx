import type { BlockId } from '@omnory/domain';
import { Button, Dialog, IconButton } from '@omnory/ui';
import { Download, Sheet, Table2, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useActions } from '../../app/ActionsContext';
import { useDoc, useServices } from '../../app/services';
import { formatBytes, useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { downloadAsset } from '../blocks/MediaBlocks';
import { createMiniApp } from '../miniapps/runtime/engine';
import { MAX_COLUMNS, MAX_ROWS } from '../miniapps/runtime/sheet';
import { type ParsedSheet, parseXlsxBytes } from './xlsx-parser';

const PAGE = 300;

const columnLabel = (index: number) => {
  let label = '';
  let n = index + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    label = String.fromCharCode(65 + rem) + label;
    n = Math.floor((n - 1) / 26);
  }
  return label;
};

export default function XlsxReader({ id }: { id: BlockId }) {
  const t = useT();
  const services = useServices();
  const actions = useActions();
  const block = useDoc((s) => s.blocks.get(id));
  const file = block?.content.kind === 'file' ? block.content : null;
  const assetId = file?.assetId ?? null;
  const [sheets, setSheets] = useState<ParsedSheet[] | null>(null);
  const [error, setError] = useState(false);
  const [active, setActive] = useState(0);
  const [limit, setLimit] = useState(PAGE);

  useEffect(() => {
    if (!assetId) return;
    let alive = true;
    void services.assets
      .bytes(assetId)
      .then((bytes) => {
        if (!alive) return;
        if (!bytes) throw new Error('missing');
        const parsed = parseXlsxBytes(bytes);
        setSheets(parsed);
        const latest = services.store.getState().blocks.get(id);
        if (latest?.content.kind === 'file' && latest.content.text === null) {
          const text = parsed
            .map((s) => `${s.name}\n${s.rows.map((r) => r.join('\t')).join('\n')}`)
            .join('\n\n')
            .slice(0, 200_000);
          services.commands.setDerived(id, { ...latest.content, text });
        }
      })
      .catch(() => alive && setError(true));
    return () => {
      alive = false;
    };
  }, [assetId, id, services]);

  const sheet = sheets?.[active] ?? null;
  const visible = useMemo(() => sheet?.rows.slice(0, limit) ?? [], [sheet, limit]);
  if (!block || !file) return null;
  const close = () => useUi.getState().closeDialog();

  const openInSheets = () => {
    if (!sheet) return;
    const cells = sheet.rows
      .slice(0, MAX_ROWS)
      .map((row) => row.slice(0, MAX_COLUMNS).map((cell) => cell.slice(0, 10_000)));
    const content = createMiniApp(
      'sheets',
      `${file.name.replace(/\.xlsx$/i, '')} · ${sheet.name}`.slice(0, 120),
      {
        cells,
      },
    );
    close();
    const created = actions.create(content, undefined, { centered: true });
    useUi.getState().toast({ message: t('daily.xlsx.imported'), tone: 'success' });
    useUi.getState().openDialog({ type: 'focus', id: created });
  };

  const importAsTables = () => {
    if (!sheets) return;
    const contents = sheets
      .filter((s) => s.rows.length > 0)
      .map((s) => ({
        kind: 'table' as const,
        header: true,
        rows: s.rows.slice(0, 100_000).map((r) => r.slice(0, 512)),
      }));
    if (contents.length === 0) return;
    close();
    actions.placeMany(contents);
    useUi.getState().toast({ message: t('daily.xlsx.imported'), tone: 'success' });
  };

  return (
    <Dialog
      open
      onClose={close}
      size="xl"
      className="docx-reader app-window xlsx-reader"
      title={file.name}
      headerActions={
        <div className="docx-header-actions">
          <Button
            size="sm"
            variant="ghost"
            icon={<Sheet size={14} />}
            disabled={!sheet}
            onClick={openInSheets}
          >
            {t('daily.xlsx.import')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            icon={<Table2 size={14} />}
            disabled={!sheets}
            onClick={importAsTables}
          >
            {t('daily.xlsx.importAll')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            icon={<Download size={14} />}
            onClick={() => void downloadAsset(services, file.assetId, file.name, file.mime)}
          >
            {t('block.download')}
          </Button>
          <IconButton label={t('common.close')} icon={<X size={16} />} onClick={close} />
        </div>
      }
    >
      <div className="docx-meta-bar">
        <span>{formatBytes(t.locale, file.size)}</span>
        {sheet && <span>{t('daily.xlsx.rows', { count: sheet.totalRows })}</span>}
        {sheet?.truncated && (
          <span className="muted">{t('daily.xlsx.truncated', { count: sheet.rows.length })}</span>
        )}
      </div>
      {sheets && sheets.length > 1 && (
        <div className="xlsx-tabs" role="tablist" aria-label={t('daily.xlsx.sheet')}>
          {sheets.map((s, i) => (
            <button
              key={`${s.name}-${i}`}
              type="button"
              role="tab"
              aria-selected={i === active}
              className="xlsx-tab"
              onClick={() => {
                setActive(i);
                setLimit(PAGE);
              }}
            >
              {s.name}
            </button>
          ))}
        </div>
      )}
      <div className="docx-scroll xlsx-scroll">
        {!sheets && !error && (
          <div className="docx-state" role="status">
            <span className="docx-spinner" aria-hidden="true" />
            <span>{t('common.loading')}</span>
          </div>
        )}
        {error && (
          <div className="docx-state">
            <p>{t('daily.xlsx.failed')}</p>
          </div>
        )}
        {sheet && (
          <table className="xlsx-grid">
            <thead>
              <tr>
                <th aria-hidden="true" />
                {Array.from({ length: sheet.rows[0]?.length ?? 0 }, (_, c) => (
                  <th key={c} scope="col">
                    {columnLabel(c)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map((row, r) => (
                <tr key={r}>
                  <th scope="row">{r + 1}</th>
                  {row.map((cell, c) => (
                    <td
                      key={c}
                      data-numeric={cell !== '' && !Number.isNaN(Number(cell)) ? true : undefined}
                    >
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {sheet && sheet.rows.length > limit && (
          <div className="gallery-more">
            <Button onClick={() => setLimit(limit + PAGE)}>{t('search.showMore')}</Button>
          </div>
        )}
      </div>
    </Dialog>
  );
}
