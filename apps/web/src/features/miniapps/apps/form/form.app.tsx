import { useI18nStore } from '../../../../i18n';
import { tr } from '../../../../app/tr';
import { ArrowDownToLine, Check, Copy, Download, Eraser, SlidersHorizontal } from 'lucide-react';
import { useState } from 'react';
import { formatFormSummary } from '../../runtime/fields';
import type { AppProps } from '../../shell/app-props';
import { AppStatusBar } from '../../shell/app-status-bar';
import { AppToolbar, ToolbarButton, ToolbarGroup } from '../../shell/app-toolbar';
import { useCreateResult } from '../shared/create-result';
import { FieldInput, updateRow } from '../shared/field-input';
import { FieldsEditor } from '../shared/fields-editor';

export function FormApp({ meta, doc, save, disabled, exportDocument }: AppProps) {
  useI18nStore((state) => state.locale);
  const [editingFields, setEditingFields] = useState(false);
  const [copied, setCopied] = useState(false);
  const createResult = useCreateResult(meta.title);
  const row = doc.rows[0] ?? {};
  const filledCount = doc.fields.filter((f) => {
    const v = row[f.key];
    return f.type === 'checkbox' ? Boolean(v) : v !== undefined && String(v).trim() !== '';
  }).length;
  const progress = doc.fields.length ? Math.round((filledCount / doc.fields.length) * 100) : 0;
  const missing = doc.fields.filter(
    (f) => f.required && (row[f.key] === undefined || row[f.key] === ''),
  );
  const summaryText = formatFormSummary(meta.title, doc.fields, row);

  return (
    <div className="ma-app ma-form">
      <AppToolbar label={tr('tools.form')}>
        <ToolbarGroup>
          <ToolbarButton
            icon={<SlidersHorizontal size={14} aria-hidden="true" />}
            label={tr('tools.editFields')}
            showLabel
            pressed={editingFields}
            disabled={disabled}
            onClick={() => setEditingFields(!editingFields)}
          />
          <ToolbarButton
            icon={<Eraser size={14} aria-hidden="true" />}
            label={tr('tools.clearResponses')}
            showLabel
            disabled={disabled || filledCount === 0}
            onClick={() => save({ rows: [{}] })}
          />
        </ToolbarGroup>
        <ToolbarGroup end>
          <ToolbarButton
            icon={
              copied ? (
                <Check size={14} aria-hidden="true" />
              ) : (
                <Copy size={14} aria-hidden="true" />
              )
            }
            label={copied ? tr('tools.summaryCopied') : tr('tools.copySummary')}
            showLabel
            disabled={filledCount === 0}
            onClick={() =>
              void navigator.clipboard?.writeText(summaryText).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1400);
              })
            }
          />
          <ToolbarButton
            icon={<ArrowDownToLine size={14} aria-hidden="true" />}
            label={tr('tools.createOnBoard')}
            showLabel
            disabled={disabled || filledCount === 0}
            onClick={() => createResult(summaryText, 'plaintext')}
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
          <section
            className="ma-inline-drawer ma-form-drawer"
            aria-label={tr('tools.configureFields')}
          >
            <header>
              <strong>{tr('tools.formFields')}</strong>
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
        <form className="ma-form-card" onSubmit={(e) => e.preventDefault()} aria-label={meta.title}>
          <div className="ma-form-header">
            <div>
              <h2>{meta.title}</h2>
              <p className="ma-hint">
                {tr('tools.filledFields', { filled: filledCount, total: doc.fields.length })}
              </p>
            </div>
            <span className="ma-form-pct" aria-hidden="true">
              {progress}%
            </span>
          </div>
          <div className="ma-progress" aria-hidden="true">
            <div className="ma-progress-bar" style={{ transform: `scaleX(${progress / 100})` }} />
          </div>
          {doc.fields.map((f) => {
            const isMissing = f.required && (row[f.key] === undefined || row[f.key] === '');
            return (
              <label
                key={f.key}
                className={`ma-form-field${f.type === 'checkbox' ? ' is-check' : ''}`}
                data-missing={isMissing || undefined}
              >
                <span>
                  {f.label}
                  {f.required && <abbr title={tr('tools.required2')}> *</abbr>}
                </span>
                <FieldInput
                  field={f}
                  value={row[f.key]}
                  disabled={disabled}
                  onChange={(value) =>
                    save({ rows: updateRow(doc.rows.length ? doc.rows : [{}], 0, f.key, value) })
                  }
                />
              </label>
            );
          })}
        </form>
      </div>
      <AppStatusBar
        start={
          <span>
            {doc.fields.length} {tr('tools.fields3')}
          </span>
        }
        end={
          <span>
            {missing.length
              ? tr('tools.missingRequired', { count: missing.length })
              : tr('tools.allFilledInSavedAutomatically')}
          </span>
        }
      />
    </div>
  );
}
