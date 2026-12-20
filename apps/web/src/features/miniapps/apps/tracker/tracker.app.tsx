import { useI18nStore } from '../../../../i18n';
import { tr } from '../../../../app/tr';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Download,
  FileSpreadsheet,
  ListPlus,
  Rows3,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useServices } from '../../../../app/services';
import { exportTrackerCsv } from '../../runtime/exports';
import { formatNumber } from '../../runtime/sheet';
import { AppEmptyState } from '../../shell/app-empty-state';
import type { AppProps } from '../../shell/app-props';
import { AppStatusBar } from '../../shell/app-status-bar';
import { AppToolbar, ToolbarButton, ToolbarGroup } from '../../shell/app-toolbar';
import { FieldInput, updateRow } from '../shared/field-input';
import { FieldsEditor } from '../shared/fields-editor';

const MAX_RECORDS = 1000;

export function TrackerApp({ meta, doc, save, disabled, report, exportDocument }: AppProps) {
  const locale = useI18nStore((state) => state.locale);
  const services = useServices();
  const [filter, setFilter] = useState('');
  const [sort, setSort] = useState<{ key: string; dir: 'asc' | 'desc' } | null>(null);
  const [editingFields, setEditingFields] = useState(false);

  const numeric = doc.fields.filter((f) => f.type === 'number');
  const checkboxes = doc.fields.filter((f) => f.type === 'checkbox');

  const indexedRows = useMemo(() => {
    const query = filter.trim().toLowerCase();
    let list = doc.rows.map((row, index) => ({ row, index }));
    if (query) {
      list = list.filter(({ row }) =>
        doc.fields.some((f) =>
          String(row[f.key] ?? '')
            .toLowerCase()
            .includes(query),
        ),
      );
    }
    if (sort) {
      const field = doc.fields.find((f) => f.key === sort.key);
      list = [...list].sort((a, b) => {
        const va = a.row[sort.key];
        const vb = b.row[sort.key];
        const cmp =
          field?.type === 'number'
            ? (Number(va) || 0) - (Number(vb) || 0)
            : field?.type === 'checkbox'
              ? Number(Boolean(va)) - Number(Boolean(vb))
              : String(va ?? '').localeCompare(String(vb ?? ''), locale);
        return sort.dir === 'asc' ? cmp : -cmp;
      });
    }
    return list;
  }, [doc.rows, doc.fields, filter, sort, locale]);

  const totals = useMemo(
    () =>
      numeric.map((f) => {
        const nums = indexedRows
          .map(({ row }) => row[f.key])
          .filter((v) => v !== undefined && v !== '' && Number.isFinite(Number(v)))
          .map(Number);
        const total = nums.reduce((sum, n) => sum + n, 0);
        return { field: f, total, average: nums.length > 1 ? total / nums.length : null };
      }),
    [indexedRows, numeric],
  );

  const checkSummary = useMemo(
    () =>
      checkboxes.slice(0, 1).map((f) => ({
        field: f,
        done: indexedRows.filter(({ row }) => Boolean(row[f.key])).length,
        total: indexedRows.length,
      })),
    [indexedRows, checkboxes],
  );

  const add = () => save({ rows: [...doc.rows, {}] });
  const toggleSort = (key: string) =>
    setSort((prev) =>
      !prev || prev.key !== key
        ? { key, dir: 'asc' }
        : prev.dir === 'asc'
          ? { key, dir: 'desc' }
          : null,
    );

  const exportCsv = async () => {
    try {
      await services.platform.saveFile(exportTrackerCsv(meta, doc));
    } catch (e) {
      report(e instanceof Error ? e.message : tr('tools.csvExportFailed'));
    }
  };

  return (
    <div className="ma-app ma-tracker">
      <AppToolbar label={tr('tools.records')}>
        <ToolbarGroup>
          <ToolbarButton
            icon={<ListPlus size={15} aria-hidden="true" />}
            label={tr('tools.addRecord')}
            showLabel
            disabled={disabled || doc.rows.length >= MAX_RECORDS}
            onClick={add}
          />
          <label className="ma-toolbar-search">
            <Search size={13} aria-hidden="true" />
            <span className="sr-only">{tr('tools.filterRecords')}</span>
            <input
              type="search"
              value={filter}
              placeholder={tr('tools.filter')}
              onChange={(e) => setFilter(e.target.value)}
            />
            {filter && (
              <button
                type="button"
                aria-label={tr('tools.clearFilter')}
                onClick={() => setFilter('')}
              >
                <X size={12} aria-hidden="true" />
              </button>
            )}
          </label>
        </ToolbarGroup>
        <ToolbarGroup end>
          <ToolbarButton
            icon={<SlidersHorizontal size={14} aria-hidden="true" />}
            label={tr('tools.fields2')}
            showLabel
            pressed={editingFields}
            disabled={disabled}
            onClick={() => setEditingFields(!editingFields)}
          />
          <ToolbarButton
            icon={<FileSpreadsheet size={15} aria-hidden="true" />}
            label="CSV"
            showLabel
            onClick={() => void exportCsv()}
          />
          <ToolbarButton
            icon={<Download size={15} aria-hidden="true" />}
            label={tr('tools.export')}
            showLabel
            onClick={() => void exportDocument()}
          />
        </ToolbarGroup>
      </AppToolbar>
      <div className="ma-scroll">
        {editingFields && (
          <section className="ma-inline-drawer" aria-label={tr('tools.configureFields')}>
            <header>
              <strong>{tr('tools.trackerFields')}</strong>
              <button
                type="button"
                className="ma-text-button"
                onClick={() => setEditingFields(false)}
              >
                {tr('tools.done')}
              </button>
            </header>
            <FieldsEditor
              fields={doc.fields}
              disabled={disabled}
              onChange={(fields) => save({ fields })}
            />
          </section>
        )}
        <dl className="ma-summary-strip">
          <div>
            <dt>{filter ? 'Encontrados' : tr('tools.records')}</dt>
            <dd>
              {indexedRows.length}
              {filter && <small> / {doc.rows.length}</small>}
            </dd>
          </div>
          {totals.map(({ field, total, average }) => (
            <div key={field.key}>
              <dt>
                {field.label} {tr('tools.total')}
              </dt>
              <dd>
                {formatNumber(total)}
                {average !== null && (
                  <small>
                    {tr('tools.average2')} {formatNumber(average)}
                  </small>
                )}
              </dd>
            </div>
          ))}
          {checkSummary.map(({ field, done, total }) => (
            <div key={field.key}>
              <dt>{field.label}</dt>
              <dd>
                {done}
                <small> / {total}</small>
              </dd>
            </div>
          ))}
        </dl>
        {doc.rows.length === 0 ? (
          <AppEmptyState
            icon={<Rows3 size={22} />}
            title={tr('tools.noRecordsYet')}
            description={tr('tools.eachRecordBecomesARowTheTotalsAboveUpdate')}
            action={
              <button type="button" className="ma-cta" disabled={disabled} onClick={add}>
                {tr('tools.createTheFirstRecord')}
              </button>
            }
          />
        ) : indexedRows.length === 0 ? (
          <AppEmptyState
            icon={<Search size={22} />}
            title={tr('tools.noRecordsMatchTheFilter')}
            description={`Nada encontrado para “${filter}”.`}
            action={
              <button type="button" className="ma-cta" onClick={() => setFilter('')}>
                {tr('tools.clearFilter')}
              </button>
            }
          />
        ) : (
          <table className="ma-records">
            <thead>
              <tr>
                <th scope="col" className="ma-index">
                  #
                </th>
                {doc.fields.map((f) => {
                  const active = sort?.key === f.key;
                  return (
                    <th key={f.key} scope="col" data-numeric={f.type === 'number' || undefined}>
                      <button
                        type="button"
                        className="ma-sort-head"
                        data-active={active || undefined}
                        onClick={() => toggleSort(f.key)}
                      >
                        <span>{f.label}</span>
                        {active &&
                          (sort.dir === 'asc' ? (
                            <ArrowUp size={12} aria-hidden="true" />
                          ) : (
                            <ArrowDown size={12} aria-hidden="true" />
                          ))}
                      </button>
                    </th>
                  );
                })}
                <th scope="col">
                  <span className="sr-only">{tr('tools.actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {indexedRows.map(({ row, index }, visibleIndex) => (
                <tr key={index}>
                  <th scope="row" className="ma-index">
                    {String(visibleIndex + 1).padStart(2, '0')}
                  </th>
                  {doc.fields.map((f) => (
                    <td key={f.key} data-numeric={f.type === 'number' || undefined}>
                      <FieldInput
                        field={f}
                        value={row[f.key]}
                        disabled={disabled}
                        label={`${f.label}, registro ${index + 1}`}
                        onChange={(value) =>
                          save({ rows: updateRow(doc.rows, index, f.key, value) })
                        }
                      />
                    </td>
                  ))}
                  <td className="ma-row-actions">
                    <button
                      type="button"
                      className="ma-row-btn"
                      aria-label={`Duplicar registro ${index + 1}`}
                      title={tr('tools.duplicateRecord')}
                      disabled={disabled || doc.rows.length >= MAX_RECORDS}
                      onClick={() => {
                        const next = [...doc.rows];
                        next.splice(index + 1, 0, { ...row });
                        save({ rows: next });
                      }}
                    >
                      <Copy size={13} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="ma-icon-danger"
                      aria-label={`Remover registro ${index + 1}`}
                      title={tr('tools.removeRecord')}
                      disabled={disabled}
                      onClick={() => save({ rows: doc.rows.filter((_, n) => n !== index) })}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={doc.fields.length + 2}>
                  <button
                    type="button"
                    className="ma-add-row"
                    disabled={disabled || doc.rows.length >= MAX_RECORDS}
                    onClick={add}
                  >
                    {tr('tools.newRecord')}
                  </button>
                </td>
              </tr>
            </tfoot>
          </table>
        )}
      </div>
      <AppStatusBar
        start={
          <span>
            {doc.fields.length} {tr('tools.fields3')}
          </span>
        }
        end={
          <span>
            {sort ? 'Ordenado · ' : ''}
            {tr('tools.savedInThisWorkspaceUpTo')} {MAX_RECORDS} {tr('tools.records2')}
          </span>
        }
      />
    </div>
  );
}
