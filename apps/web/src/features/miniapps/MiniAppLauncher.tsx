import { type MessageKey, useI18nStore } from '../../i18n';
import { tr } from '../../app/tr';
import { AppArtwork, AppGlyph } from './identity';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  miniAppIdSchema,
  miniAppDocumentSchema,
  miniAppMetadataSchema,
  emptyDoc,
  type BlockContent,
  type MiniAppDocument,
  type MiniAppId,
} from '@omnory/domain';
import { Button, Dialog } from '@omnory/ui';
import { useMemo, useState } from 'react';
import { useActions } from '../../app/ActionsContext';
import { useUi } from '../../state/ui';
import { evaluateCalculator } from './apps/calculator/calculator.app';
import { createMiniApp } from './runtime/engine';
import { BUILDER_TEMPLATES, slugifyFieldKey, type BuilderTemplate } from './runtime/fields';
import { formatNumber } from './runtime/sheet';

const catalog: { id: string; title: string; detail: string; category: string }[] = [
  {
    id: 'writer',
    title: 'Writer',
    get detail() {
      return tr('tools.aDocumentWithFormattingTablesWordCountsAndComfortable');
    },
    category: 'Escrever',
  },
  {
    id: 'notepad',
    title: 'Notepad',
    get detail() {
      return tr('tools.plainTextWithSyntaxHighlightingSearchAndExport');
    },
    category: 'Escrever',
  },
  {
    id: 'sheets',
    title: 'Sheets',
    get detail() {
      return tr('tools.aSpreadsheetWithCellsSumAverageReferencesAndCsv');
    },
    category: 'Organizar',
  },
  {
    id: 'tracker',
    title: 'Tracker',
    get detail() {
      return tr('tools.filterableRecordsSortingCustomColumnsAndTotals');
    },
    category: 'Organizar',
  },
  {
    id: 'calculator',
    get title() {
      return tr('tools.calculator');
    },
    get detail() {
      return tr('tools.everydayCalculationsWithClickableHistoryAndFullKeyboardSupport');
    },
    category: 'Ferramentas',
  },
  {
    id: 'live',
    title: 'Live Object',
    get detail() {
      return tr('tools.aLiveIndicatorConnectedToNumbersTrackersOrChecklists');
    },
    category: 'Organizar',
  },
  {
    id: 'converter',
    get title() {
      return tr('tools.converter');
    },
    get detail() {
      return tr('tools.jsonCsvAndInstantTransformationsWithExamples');
    },
    category: 'Ferramentas',
  },
  {
    id: 'automation',
    get title() {
      return tr('tools.localAutomation');
    },
    get detail() {
      return tr('tools.chainTextOperationsWithReadyMadeRecipesAndA');
    },
    category: 'Ferramentas',
  },
  {
    id: 'code-studio',
    title: 'Code Studio',
    get detail() {
      return tr('tools.aLocalProjectWithMultipleFilesTabsAndZip');
    },
    category: 'Criar',
  },
  {
    id: 'pdf',
    title: 'PDF Studio',
    get detail() {
      return tr('tools.openAPdfToReadSearchRotateExtractAnd');
    },
    category: 'Arquivos',
  },
  {
    id: 'image',
    title: 'Image Studio',
    get detail() {
      return tr('tools.importAnImageToCropAdjustAndConvert');
    },
    category: 'Arquivos',
  },
  {
    id: 'builder',
    get title() {
      return tr('tools.createMyApp2');
    },
    get detail() {
      return tr('tools.buildAFormTrackerOrCalculatorUsingTemplates');
    },
    category: 'Criar',
  },
];

const CATEGORIES: Record<string, MessageKey> = {
  Todos: 'tools.all',
  Escrever: 'tools.writing',
  Organizar: 'tools.organize',
  Ferramentas: 'tools.tools',
  Criar: 'tools.create',
  Arquivos: 'tools.files',
};

export default function MiniAppLauncher() {
  const locale = useI18nStore((state) => state.locale);
  const actions = useActions();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('Todos');
  const [error, setError] = useState('');
  const [builder, setBuilder] = useState(false);
  const [title, setTitle] = useState(tr('tools.myApp'));
  const [mode, setMode] = useState<'form' | 'tracker' | 'calculator'>('form');
  const [fields, setFields] = useState<MiniAppDocument['fields']>([
    { key: 'valor', label: tr('tools.value'), type: 'number', required: false },
  ]);
  const [expression, setExpression] = useState('valor * 2');
  const [sampleValues, setSampleValues] = useState<Record<string, number>>({ valor: 100 });

  const open = (content: BlockContent) => {
    const id = actions.create(content);
    useUi.getState().openDialog({ type: 'focus', id });
  };

  const applyTemplate = (tpl: BuilderTemplate) => {
    setTitle(tpl.title);
    setMode(tpl.mode);
    setFields(tpl.fields.map((f) => ({ ...f })));
    setExpression(tpl.expression || (tpl.fields[0]?.key ?? 'valor'));
    setSampleValues(
      Object.fromEntries(
        tpl.fields
          .filter((f) => f.type === 'number')
          .map((f, idx) => [f.key, idx === 0 ? 100 : 20]),
      ),
    );
  };

  const launch = (id: string) => {
    if (id === 'builder') {
      setBuilder(true);
      return;
    }
    if (id === 'writer') return open({ kind: 'text', presentation: 'writer', doc: emptyDoc() });
    if (id === 'notepad')
      return open({
        kind: 'code',
        source: '',
        language: 'plaintext',
        filename: tr('tools.notesTxt'),
        lineNumbers: false,
      });
    if (id === 'pdf' || id === 'image') {
      document.getElementById(`miniapp-import-${id}`)?.click();
      return;
    }
    const defaultTrackerFields: MiniAppDocument['fields'] = [
      { key: 'descricao', label: tr('tools.description'), type: 'text', required: false },
      { key: 'valor', label: tr('tools.value'), type: 'number', required: false },
      { key: 'data', label: tr('tools.date'), type: 'date', required: false },
    ];
    open(
      createMiniApp(id as MiniAppId, catalog.find((a) => a.id === id)!.title, {
        fields: id === 'tracker' ? defaultTrackerFields : [],
        rows: id === 'tracker' ? [{}] : [],
        expression: id === 'live' ? 'valor' : '',
        cells:
          id === 'sheets'
            ? Array.from({ length: 16 }, () => Array.from({ length: 8 }, () => ''))
            : [],
        files:
          id === 'code-studio'
            ? [
                {
                  name: 'main.ts',
                  source: tr('tools.starterCode'),
                },
              ]
            : [],
        source: id === 'converter' ? tr('tools.starterJson') : '',
      }),
    );
  };

  const filteredCatalog = useMemo(() => {
    const q = query.trim().toLocaleLowerCase(locale);
    return catalog.filter(
      (a) =>
        (category === 'Todos' || a.category === category) &&
        (!q ||
          `${a.title} ${a.detail} ${tr(CATEGORIES[a.category]!)}`
            .toLocaleLowerCase(locale)
            .includes(q)),
    );
  }, [category, query, locale]);

  const numericFields = fields.filter((f) => f.type === 'number');
  const previewEval = useMemo(() => {
    if (mode !== 'calculator') return null;
    const vals = Object.fromEntries(numericFields.map((f) => [f.key, sampleValues[f.key] ?? 10]));
    return evaluateCalculator(expression, vals);
  }, [mode, numericFields, sampleValues, expression]);

  const swapField = (from: number, to: number) => {
    const next = [...fields];
    [next[from], next[to]] = [next[to]!, next[from]!];
    setFields(next);
  };

  const updateFieldLabel = (index: number, nextLabel: string) => {
    const current = fields[index];
    if (!current) return;
    const isAutoKey = /^campo(_\d+|_[a-z0-9]+)?$/.test(current.key);
    let nextKey = current.key;
    if (isAutoKey && nextLabel.trim()) {
      const taken = new Set(fields.filter((_, n) => n !== index).map((f) => f.key));
      nextKey = slugifyFieldKey(nextLabel, taken);
    }
    setFields(
      fields.map((item, n) => (n === index ? { ...item, label: nextLabel, key: nextKey } : item)),
    );
    if (nextKey !== current.key && expression.includes(current.key)) {
      setExpression(expression.replaceAll(current.key, nextKey));
    }
  };

  return (
    <Dialog
      open
      title={builder ? tr('tools.createApp') : tr('tools.miniapps')}
      onClose={() => useUi.getState().closeDialog()}
      size="lg"
      className={`miniapps-dialog ${builder ? 'is-builder' : 'is-library'}`}
    >
      <div className="ui-dialog-body miniapps-body">
        {!builder ? (
          <>
            <header className="miniapps-intro">
              <div>
                <h2>{tr('tools.whatShallWeCreate')}</h2>
                <p>{tr('tools.localToolsThatLiveOnYourBoardAndSave')}</p>
              </div>
              <button type="button" className="library-create" onClick={() => setBuilder(true)}>
                <Plus size={15} aria-hidden="true" /> {tr('tools.createMyApp')}
              </button>
            </header>
            <div className="library-toolbar">
              <nav className="library-categories" aria-label={tr('tools.appCategories')}>
                {Object.keys(CATEGORIES).map((c) => (
                  <button
                    type="button"
                    key={c}
                    aria-pressed={category === c}
                    onClick={() => setCategory(c)}
                  >
                    {tr(CATEGORIES[c]!)}
                  </button>
                ))}
              </nav>
              <label className="library-search">
                <Search size={14} aria-hidden="true" />
                <span className="sr-only">{tr('tools.findAnApp')}</span>
                <input
                  autoFocus
                  className="ui-input"
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && filteredCatalog.length === 1) {
                      e.preventDefault();
                      launch(filteredCatalog[0]!.id);
                    }
                  }}
                  placeholder={tr('tools.searchTools')}
                />
                {query && (
                  <button
                    type="button"
                    className="library-search-clear"
                    aria-label={tr('tools.clearSearch')}
                    onClick={() => setQuery('')}
                  >
                    <X size={13} aria-hidden="true" />
                  </button>
                )}
              </label>
            </div>
            {filteredCatalog.length === 0 ? (
              <div className="library-empty" role="status">
                <strong>{tr('tools.noToolsFound')}</strong>
                <p>{tr('tools.tryAnotherTermOrReturnToAllCategories')}</p>
                <Button
                  size="sm"
                  onClick={() => {
                    setQuery('');
                    setCategory('Todos');
                  }}
                >
                  {tr('tools.showAll')}
                </Button>
              </div>
            ) : (
              <div className="miniapps-catalog">
                {filteredCatalog.map((app) => (
                  <button className="miniapp-tile" key={app.id} onClick={() => launch(app.id)}>
                    <AppArtwork id={app.id} />
                    <div className="library-app-heading">
                      <AppGlyph id={app.id} small />
                      <strong>{app.title}</strong>
                      <ArrowUpRight size={15} aria-hidden="true" />
                    </div>
                    <span className="library-app-description">{app.detail}</span>
                  </button>
                ))}
              </div>
            )}
          </>
        ) : (
          <form
            className="form-stack builder-layout"
            onSubmit={(e) => {
              e.preventDefault();
              open(
                createMiniApp(mode, title, {
                  fields,
                  rows: [{}],
                  expression: mode === 'calculator' ? expression : '',
                }),
              );
            }}
          >
            <div className="builder-controls">
              <Button onClick={() => setBuilder(false)}>{tr('tools.allApps')}</Button>
              <div className="builder-templates" aria-label={tr('tools.quickTemplates')}>
                <span className="builder-templates-label">
                  <Sparkles size={13} aria-hidden="true" /> {tr('tools.startFromATemplate')}
                </span>
                <div className="ma-chips">
                  {BUILDER_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      className="ma-chip ma-chip-sans"
                      title={tpl.description}
                      onClick={() => applyTemplate(tpl)}
                    >
                      {tpl.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="builder-identity-row">
                <label className="ui-field">
                  <span className="ui-label">{tr('tools.appName')}</span>
                  <input
                    className="ui-input"
                    required
                    maxLength={120}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                </label>
                <label className="ui-field">
                  <span className="ui-label">{tr('tools.type')}</span>
                  <select
                    className="ui-input"
                    value={mode}
                    onChange={(e) => setMode(e.target.value as typeof mode)}
                  >
                    <option value="form">{tr('tools.form')}</option>
                    <option value="tracker">{tr('tools.recordTracker')}</option>
                    <option value="calculator">{tr('tools.calculator')}</option>
                  </select>
                </label>
              </div>
              <div className="builder-section-head">
                <h3>
                  {tr('tools.fields')}
                  {fields.length})
                </h3>
                <button
                  type="button"
                  className="ma-text-button"
                  disabled={fields.length >= 100}
                  onClick={() => {
                    const taken = new Set(fields.map((f) => f.key));
                    const label = tr('tools.fieldNumber', { number: fields.length + 1 });
                    const key = slugifyFieldKey(label, taken);
                    setFields([
                      ...fields,
                      {
                        key,
                        label,
                        type: mode === 'calculator' ? 'number' : 'text',
                        required: false,
                      },
                    ]);
                  }}
                >
                  {tr('tools.addField')}
                </button>
              </div>
              {fields.map((f, i) => (
                <fieldset className="miniapp-builder-field" key={f.key}>
                  <legend>
                    {tr('tools.field')} {i + 1}
                    {mode === 'calculator' && <code className="ma-key-badge">{f.key}</code>}
                  </legend>
                  <label className="ui-field">
                    <span className="ui-label">
                      {tr('tools.fieldLabel')} {i + 1}
                    </span>
                    <input
                      className="ui-input"
                      required
                      maxLength={80}
                      value={f.label}
                      onChange={(e) => updateFieldLabel(i, e.target.value)}
                    />
                  </label>
                  <label className="ui-field">
                    <span className="ui-label">
                      {tr('tools.fieldType')} {i + 1}
                    </span>
                    <select
                      className="ui-input"
                      value={f.type}
                      onChange={(e) =>
                        setFields(
                          fields.map((a, n) =>
                            n === i ? { ...a, type: e.target.value as typeof f.type } : a,
                          ),
                        )
                      }
                    >
                      {['text', 'number', 'date', 'checkbox'].map((t) => (
                        <option key={t} value={t}>
                          {
                            (
                              {
                                text: tr('tools.text'),
                                number: tr('tools.number'),
                                date: tr('tools.date'),
                                checkbox: tr('tools.yesNo'),
                              } as Record<string, string>
                            )[t]
                          }
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={f.required}
                      onChange={(e) =>
                        setFields(
                          fields.map((a, n) =>
                            n === i ? { ...a, required: e.target.checked } : a,
                          ),
                        )
                      }
                    />{' '}
                    {tr('tools.required')}
                  </label>
                  <div className="builder-field-tools">
                    <button
                      type="button"
                      className="ma-tool"
                      aria-label={tr('tools.moveFieldUp', { number: i + 1 })}
                      disabled={i === 0}
                      onClick={() => swapField(i, i - 1)}
                    >
                      <ArrowUp size={13} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="ma-tool"
                      aria-label={tr('tools.moveFieldDown', { number: i + 1 })}
                      disabled={i === fields.length - 1}
                      onClick={() => swapField(i, i + 1)}
                    >
                      <ArrowDown size={13} aria-hidden="true" />
                    </button>
                    <Button
                      disabled={fields.length === 1}
                      onClick={() => setFields(fields.filter((_, n) => n !== i))}
                    >
                      <Trash2 size={12} aria-hidden="true" /> {tr('tools.removeField')} {i + 1}
                    </Button>
                  </div>
                </fieldset>
              ))}
              {mode === 'calculator' && (
                <div className="builder-formula-box">
                  <label className="ui-field">
                    <span className="ui-label">
                      {tr('tools.formulaKeys')} {fields.map((f) => f.key).join(', ')}
                    </span>
                    <input
                      className="ui-input ma-formula"
                      required
                      spellCheck={false}
                      value={expression}
                      onChange={(e) => setExpression(e.target.value)}
                    />
                  </label>
                  {numericFields.length > 0 && (
                    <div className="ma-chips">
                      {numericFields.map((f) => (
                        <button
                          key={f.key}
                          type="button"
                          className="ma-chip"
                          onClick={() =>
                            setExpression(`${expression}${expression.trim() ? ' + ' : ''}${f.key}`)
                          }
                        >
                          + {f.key}
                        </button>
                      ))}
                    </div>
                  )}
                  {previewEval && !previewEval.ok && (
                    <p className="ma-error">{previewEval.error}</p>
                  )}
                </div>
              )}
              <p className="ui-hint">{tr('tools.thisAppOnlyAccessesItsOwnDataNoExecutable')}</p>
              <Button type="submit" variant="primary" disabled={!title.trim()}>
                {tr('tools.createAppOnBoard')}
              </Button>
            </div>
            <aside className="builder-preview" aria-label={tr('tools.appPreview')}>
              <div className="builder-preview-caption">
                <span className="status-dot" /> {tr('tools.livePreview')}{' '}
                {mode === 'form'
                  ? tr('tools.form')
                  : mode === 'tracker'
                    ? 'Tracker'
                    : tr('tools.calculator')}
              </div>
              <div className="builder-preview-paper">
                <div className="builder-preview-head">
                  <AppGlyph id={mode} small />
                  <h2>{title || tr('tools.yourApp')}</h2>
                </div>
                {mode === 'tracker' ? (
                  <div className="builder-preview-table">
                    <div className="builder-preview-thead">
                      {fields.slice(0, 4).map((f) => (
                        <span key={f.key}>{f.label || tr('tools.field')}</span>
                      ))}
                    </div>
                    <div className="builder-preview-trow">
                      {fields.slice(0, 4).map((f) => (
                        <span key={f.key}>
                          {f.type === 'number'
                            ? '120,00'
                            : f.type === 'date'
                              ? tr('tools.today')
                              : f.type === 'checkbox'
                                ? '✓'
                                : tr('tools.example')}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : (
                  fields.map((f) => (
                    <div className="builder-preview-field" key={f.key}>
                      <span>
                        {f.label || tr('tools.unnamedField')}
                        {f.required ? ' *' : ''}
                      </span>
                      {mode === 'calculator' && f.type === 'number' ? (
                        <input
                          type="number"
                          className="builder-preview-input"
                          aria-label={`Testar ${f.label}`}
                          value={sampleValues[f.key] ?? 10}
                          onChange={(e) =>
                            setSampleValues({
                              ...sampleValues,
                              [f.key]: Number(e.target.value) || 0,
                            })
                          }
                        />
                      ) : (
                        <div>
                          {f.type === 'number'
                            ? '0,00'
                            : f.type === 'date'
                              ? tr('tools.dateExample')
                              : f.type === 'checkbox'
                                ? '☐'
                                : tr('tools.typeHere')}
                        </div>
                      )}
                    </div>
                  ))
                )}
                {mode === 'calculator' && (
                  <div className="builder-preview-result">
                    <span>{tr('tools.testResult')}</span>
                    <strong>{previewEval?.ok ? formatNumber(previewEval.value) : '—'}</strong>
                    <code>{expression}</code>
                  </div>
                )}
              </div>
              <p className="builder-preview-note">
                {tr('tools.youCanAlsoAddOrAdjustFieldsAfterPlacing')}
              </p>
            </aside>
          </form>
        )}
        {!builder && (
          <footer className="miniapp-import">
            <label className="ui-field">
              <span className="ui-label">
                <Upload size={14} aria-hidden="true" />
                {tr('tools.importOmnoryAppMiniappJson')}
              </span>
              <input
                type="file"
                accept="application/json,.json"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  try {
                    if (file.size > 2_100_000) throw new Error(tr('tools.limit2MbLimit'));
                    const raw = JSON.parse(await file.text());
                    if (raw.format !== 'omnory.miniapp' || raw.version !== 1)
                      throw new Error(tr('tools.invalidAppFile'));
                    const app = miniAppMetadataSchema.parse(raw.app);
                    if (app.schemaVersion !== 1) throw new Error(tr('tools.unsupportedVersion'));
                    const id = miniAppIdSchema.parse(app.id);
                    const document = miniAppDocumentSchema.parse(raw.document);
                    open(createMiniApp(id, app.title, document));
                  } catch (e) {
                    setError(e instanceof Error ? e.message : tr('tools.invalidFile'));
                  }
                }}
              />
            </label>
            <span className="miniapp-import-hint">
              {filteredCatalog.length} {filteredCatalog.length === 1 ? 'ferramenta' : 'ferramentas'}
            </span>
          </footer>
        )}
        {error && (
          <p role="alert" className="ma-error">
            {error}
          </p>
        )}
        {(['pdf', 'image'] as const).map((type) => (
          <input
            key={type}
            id={`miniapp-import-${type}`}
            type="file"
            accept={type === 'pdf' ? 'application/pdf' : 'image/*'}
            hidden
            onChange={async (e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = '';
              if (!files.length) return;
              await actions.importFiles(files);
              const id = actions.selectedIds()[0];
              if (id) useUi.getState().openDialog({ type: 'focus', id });
            }}
          />
        ))}
      </div>
    </Dialog>
  );
}
