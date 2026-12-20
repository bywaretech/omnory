import { useI18nStore } from '../../../../i18n';
import { tr } from '../../../../app/tr';
import { CodeEditor, detectLanguage, languageLabel } from '@omnory/editors';
import {
  Check,
  Copy,
  CopyPlus,
  Download,
  FileCode2,
  FilePlus2,
  FolderOpen,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { Suspense, useEffect, useState } from 'react';
import { useUi } from '../../../../state/ui';
import { languageForFile } from '../../runtime/file-language';
import { textStats } from '../../runtime/text-operations';
import type { AppProps } from '../../shell/app-props';
import { AppStatusBar } from '../../shell/app-status-bar';
import {
  AppToolbar,
  ToolbarButton,
  ToolbarFileButton,
  ToolbarGroup,
} from '../../shell/app-toolbar';

const MAX_FILES = 100;

function langTone(language: string): string {
  if (language === 'typescript') return 'var(--tag-blue)';
  if (language === 'javascript') return 'var(--tag-amber)';
  if (language === 'json' || language === 'yaml') return 'var(--tag-green)';
  if (language === 'html' || language === 'css') return 'var(--tag-violet)';
  if (language === 'python' || language === 'rust') return 'var(--tag-red)';
  return 'var(--text-3)';
}

export function CodeStudioApp({ doc, save, disabled, report, exportDocument }: AppProps) {
  const locale = useI18nStore((state) => state.locale);
  const [active, setActive] = useState(0);
  const [filter, setFilter] = useState('');
  const [copied, setCopied] = useState(false);
  const files = doc.files;
  const index = Math.min(active, Math.max(0, files.length - 1));
  const file = files[index];
  const [nameDraft, setNameDraft] = useState(file?.name ?? '');

  useEffect(() => {
    setNameDraft(file?.name ?? '');
  }, [index, file?.name]);

  const language = file ? languageForFile(file.name, detectLanguage, file.source) : 'plaintext';
  const stats = textStats(file?.source ?? '');

  const update = (patch: Partial<{ name: string; source: string }>) =>
    save({ files: files.map((f, i) => (i === index ? { ...f, ...patch } : f)) });

  const createFile = () => {
    save({ files: [...files, { name: `arquivo-${files.length + 1}.txt`, source: '' }] });
    setActive(files.length);
  };

  const duplicateFile = () => {
    if (!file || files.length >= MAX_FILES) return;
    const dot = file.name.lastIndexOf('.');
    const copyName =
      dot > 0 ? `${file.name.slice(0, dot)}-copia${file.name.slice(dot)}` : `${file.name}-copia`;
    const next = [...files];
    next.splice(index + 1, 0, { name: copyName, source: file.source });
    save({ files: next });
    setActive(index + 1);
  };

  const importFiles = async (selected: File[]) => {
    try {
      if (selected.reduce((n, f) => n + f.size, 0) > 2_000_000)
        throw new Error(tr('tools.theFilesExceedThe2MbLimit'));
      if (files.length + selected.length > MAX_FILES)
        throw new Error(tr('tools.projectFileLimit', { count: MAX_FILES }));
      const added = await Promise.all(
        selected.map(async (f) => ({ name: f.name, source: await f.text() })),
      );
      save({ files: [...files, ...added] });
      setActive(files.length);
    } catch (e) {
      report(e instanceof Error ? e.message : tr('tools.invalidImport'));
    }
  };

  const visibleFiles = files
    .map((f, i) => ({ file: f, index: i }))
    .filter(({ file: f }) => !filter.trim() || f.name.toLowerCase().includes(filter.toLowerCase()));

  return (
    <div className="ma-app ma-studio">
      <aside className="studio-explorer" aria-label={tr('tools.projectFiles')}>
        <header>
          <span>
            <FolderOpen size={14} aria-hidden="true" /> {tr('tools.project')}
          </span>
          <span className="ma-explorer-actions">
            <ToolbarButton
              icon={<FilePlus2 size={14} aria-hidden="true" />}
              label={tr('tools.newFile')}
              disabled={disabled || files.length >= MAX_FILES}
              onClick={createFile}
            />
          </span>
        </header>
        {files.length > 4 && (
          <label className="ma-explorer-filter">
            <Search size={12} aria-hidden="true" />
            <span className="sr-only">{tr('tools.filterFiles')}</span>
            <input
              type="search"
              placeholder={tr('tools.filterFiles2')}
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </label>
        )}
        <ul>
          {visibleFiles.map(({ file: f, index: i }) => {
            const lang = languageForFile(f.name, detectLanguage, f.source);
            return (
              <li key={i} data-active={i === index || undefined}>
                <button
                  type="button"
                  onClick={() => setActive(i)}
                  aria-current={i === index || undefined}
                >
                  <span
                    className="ma-lang-dot"
                    style={{ background: langTone(lang) }}
                    aria-hidden="true"
                  />
                  <span>{f.name}</span>
                </button>
                {files.length > 1 && (
                  <button
                    type="button"
                    className="ma-icon-danger"
                    aria-label={`Remover ${f.name}`}
                    title={tr('tools.removeFile')}
                    disabled={disabled}
                    onClick={() => {
                      save({ files: files.filter((_, n) => n !== i) });
                      setActive(Math.max(0, i - 1));
                    }}
                  >
                    <Trash2 size={13} aria-hidden="true" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        <footer>{tr('tools.localFiles', { count: files.length })}</footer>
      </aside>
      <section className="ma-studio-main">
        <AppToolbar label={tr('tools.editor')}>
          <ToolbarGroup>
            <div className="ma-tabs" role="tablist" aria-label={tr('tools.openFiles')}>
              {files.map((f, i) => (
                <button
                  key={i}
                  type="button"
                  role="tab"
                  aria-selected={i === index}
                  onClick={() => setActive(i)}
                >
                  {f.name}
                </button>
              ))}
            </div>
          </ToolbarGroup>
          <ToolbarGroup end>
            <span className="ma-studio-mobile-new">
              <ToolbarButton
                icon={<FilePlus2 size={15} aria-hidden="true" />}
                label={tr('tools.createFile')}
                disabled={disabled || files.length >= MAX_FILES}
                onClick={createFile}
              />
            </span>
            <ToolbarFileButton
              icon={<Upload size={15} aria-hidden="true" />}
              label={tr('tools.import')}
              multiple
              disabled={disabled}
              onFiles={(f) => void importFiles(f)}
            />
            <ToolbarButton
              icon={<Download size={15} aria-hidden="true" />}
              label={tr('tools.export')}
              showLabel
              onClick={() => void exportDocument()}
            />
          </ToolbarGroup>
        </AppToolbar>
        {file && (
          <>
            <div className="ma-breadcrumb">
              <FileCode2 size={13} aria-hidden="true" />
              <input
                aria-label={tr('tools.fileName')}
                className="ma-inline-input"
                spellCheck={false}
                disabled={disabled}
                value={nameDraft}
                onChange={(e) => {
                  const next = e.target.value;
                  setNameDraft(next);
                  if (next.trim()) update({ name: next });
                }}
                onBlur={() => {
                  const trimmed = nameDraft.trim() || 'sem-nome.txt';
                  setNameDraft(trimmed);
                  if (trimmed !== file.name) update({ name: trimmed });
                }}
              />
              <span className="ma-breadcrumb-actions">
                <ToolbarButton
                  icon={
                    copied ? (
                      <Check size={13} aria-hidden="true" />
                    ) : (
                      <Copy size={13} aria-hidden="true" />
                    )
                  }
                  label={copied ? tr('tools.codeCopied') : tr('tools.copyCode')}
                  onClick={() =>
                    void navigator.clipboard?.writeText(file.source).then(() => {
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1400);
                    })
                  }
                />
                <ToolbarButton
                  icon={<CopyPlus size={13} aria-hidden="true" />}
                  label={tr('tools.duplicateFile')}
                  disabled={disabled || files.length >= MAX_FILES}
                  onClick={duplicateFile}
                />
              </span>
            </div>
            {disabled ? (
              <pre className="ma-code-readonly">{file.source}</pre>
            ) : (
              <Suspense fallback={<pre className="ma-code-readonly">{file.source}</pre>}>
                <div className="miniapp-code">
                  <CodeEditor
                    key={index}
                    source={file.source}
                    language={language}
                    lineNumbers
                    label={tr('tools.codeForFile', { name: file.name })}
                    autoFocus={false}
                    onExit={() => useUi.getState().closeDialog()}
                    onChange={(source) => update({ source })}
                  />
                </div>
              </Suspense>
            )}
          </>
        )}
        <AppStatusBar
          start={
            <span className="ma-studio-lang">
              <span
                className="ma-lang-dot"
                style={{ background: langTone(language) }}
                aria-hidden="true"
              />
              {languageLabel(language)}
            </span>
          }
          end={
            <>
              <span>
                {stats.lines} {tr('tools.lines2')}
              </span>
              <span>
                {stats.characters.toLocaleString(locale)} {tr('tools.characters')}
              </span>
              <span>{tr('tools.utf8LocalNoExecution')}</span>
            </>
          }
        />
      </section>
    </div>
  );
}
