import { useI18nStore } from '../../../i18n';
import { tr } from '../../../app/tr';
import type { BlockId, MiniAppDocument, MiniAppMetadata } from '@omnory/domain';
import { Activity, FileCode2 } from 'lucide-react';
import { useMemo } from 'react';
import { useDoc } from '../../../app/services';
import { useUi } from '../../../state/ui';
import { evaluateCalculator } from '../apps/calculator/calculator.app';
import { AppGlyph, appIdentity } from '../identity';
import { displayExpression, evaluateExpression } from '../runtime/calculator';
import { readLiveFromBlocks } from '../runtime/live';
import { evaluateGrid, formatNumber } from '../runtime/sheet';
import { CONVERTER_TARGETS, operationLabel } from '../runtime/text-operations';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function summary(meta: MiniAppMetadata, doc: MiniAppDocument): string {
  switch (meta.id) {
    case 'sheets': {
      const filled = doc.cells.flat().filter((c) => c.trim() !== '').length;
      return filled
        ? `${plural(filled, tr('tools.filledCell'), tr('tools.filledCells'))} · ${doc.cells.length}×${doc.cells[0]?.length ?? 0}`
        : `${tr('tools.lineCount', { count: doc.cells.length })} · ${tr('tools.columnCount', { count: doc.cells[0]?.length ?? 0 })}`;
    }
    case 'code-studio':
      return tr('tools.fileCount', { count: doc.files.length });
    case 'tracker':
      return tr('tools.recordCount', { count: doc.rows.length });
    case 'calculator':
      return doc.fields.length
        ? doc.fields.map((f) => f.label).join(' · ')
        : doc.expression
          ? displayExpression(doc.expression)
          : tr('tools.historyCount', { count: doc.rows.length });
    case 'form': {
      const row = doc.rows[0] ?? {};
      const filled = doc.fields.filter((f) => {
        const v = row[f.key];
        return f.type === 'checkbox' ? Boolean(v) : v !== undefined && String(v).trim() !== '';
      }).length;
      return tr('tools.filledFields', { filled, total: doc.fields.length });
    }
    case 'automation':
      return doc.steps.length
        ? tr('tools.flowCount', { count: doc.steps.length })
        : tr('tools.buildYourWorkflow');
    case 'live':
      return doc.bindings.length ? tr('tools.connectedIndicator') : tr('tools.chooseABoardValue');
    default: {
      const target = CONVERTER_TARGETS.find((t) => t.id === doc.target);
      return target ? target.label : tr('tools.transformDataAndText');
    }
  }
}

export function MiniAppPreview({
  id,
  meta,
  doc,
}: {
  id: BlockId;
  meta: MiniAppMetadata;
  doc: MiniAppDocument;
}) {
  const locale = useI18nStore((state) => state.locale);
  const blocks = useDoc((s) => (meta.id === 'live' ? s.blocks : null));
  const values = Object.fromEntries(
    doc.fields
      .filter((f) => f.type === 'number')
      .map((f) => [f.key, Number(doc.rows[0]?.[f.key] ?? 0) || 0]),
  );
  const calculated =
    meta.id !== 'calculator'
      ? null
      : doc.fields.length
        ? evaluateCalculator(doc.expression, values)
        : evaluateExpression(doc.expression);

  const liveReading = useMemo(() => {
    if (meta.id !== 'live' || !blocks) return null;
    return readLiveFromBlocks(blocks, doc.bindings[0]?.blockId, doc.expression, locale);
  }, [meta.id, blocks, doc.bindings, doc.expression, locale]);

  const sheetPreview = useMemo(() => {
    if (meta.id !== 'sheets') return null;
    return evaluateGrid(
      doc.cells.slice(0, 3).map((r) => r.slice(0, 4)),
      locale,
    );
  }, [meta.id, doc.cells, locale]);

  const trackerTotal = useMemo(() => {
    if (meta.id !== 'tracker') return null;
    const numField = doc.fields.find((f) => f.type === 'number');
    if (!numField) return null;
    return {
      label: numField.label,
      total: doc.rows.reduce((sum, r) => sum + (Number(r[numField.key]) || 0), 0),
    };
  }, [meta.id, doc.fields, doc.rows]);

  const formProgress = useMemo(() => {
    if (meta.id !== 'form' || !doc.fields.length) return null;
    const row = doc.rows[0] ?? {};
    const filled = doc.fields.filter((f) => {
      const v = row[f.key];
      return f.type === 'checkbox' ? Boolean(v) : v !== undefined && String(v).trim() !== '';
    }).length;
    return Math.round((filled / doc.fields.length) * 100);
  }, [meta.id, doc.fields, doc.rows]);

  return (
    <div className="miniapp-preview" data-app={meta.id}>
      <span className="miniapp-preview-brand">
        <AppGlyph id={meta.id} small />
        {appIdentity(meta.id).label}
      </span>
      <strong>{meta.title}</strong>
      <span className="miniapp-preview-summary">
        {liveReading?.state === 'ok' ? (
          <>
            <Activity size={11} aria-hidden="true" /> {liveReading.title}
          </>
        ) : (
          summary(meta, doc)
        )}
      </span>
      {meta.id === 'code-studio' && (
        <span className="preview-file-list">
          {doc.files.slice(0, 3).map((file, i) => (
            <span key={i}>
              <FileCode2 size={11} aria-hidden="true" />
              {file.name}
            </span>
          ))}
        </span>
      )}
      {meta.id === 'sheets' && sheetPreview && (
        <span className="preview-cells">
          {sheetPreview.slice(0, 2).flatMap((row, r) =>
            row.slice(0, 4).map((cell, c) => (
              <span key={`${r}:${c}`} data-numeric={cell.numeric || undefined}>
                {cell.value.slice(0, 10)}
              </span>
            )),
          )}
        </span>
      )}
      {meta.id === 'tracker' && trackerTotal && (
        <div className="preview-metric">
          <span>
            {trackerTotal.label} {tr('tools.total')}
          </span>
          <output>{formatNumber(trackerTotal.total)}</output>
        </div>
      )}
      {meta.id === 'form' && formProgress !== null && (
        <div className="preview-progress" aria-hidden="true">
          <div className="preview-progress-bar" style={{ width: `${formProgress}%` }} />
        </div>
      )}
      {meta.id === 'automation' && doc.steps.length > 0 && (
        <span className="preview-step-chips">
          {doc.steps.slice(0, 3).map((step, i) => (
            <span key={`${step}-${i}`}>{operationLabel(step)}</span>
          ))}
          {doc.steps.length > 3 && <span>+{doc.steps.length - 3}</span>}
        </span>
      )}
      {meta.id === 'live' && liveReading && liveReading.state !== 'unbound' && (
        <output className="preview-live-value">
          {liveReading.state === 'ok' ? formatNumber(liveReading.value) : '—'}
        </output>
      )}
      {calculated && <output>{calculated.ok ? formatNumber(calculated.value) : '—'}</output>}
      <button
        type="button"
        className="miniapp-open"
        onClick={() => useUi.getState().openDialog({ type: 'focus', id })}
      >
        {tr('tools.openApp')}
      </button>
    </div>
  );
}
