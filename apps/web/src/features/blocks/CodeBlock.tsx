import { tr } from '../../app/tr';
import { CodeEditor, CodeView, detectLanguage, LANGUAGES, languageLabel } from '@omnory/editors';
import { IconButton } from '@omnory/ui';
import { Braces, Check, Copy, ListTree } from 'lucide-react';
import { Suspense, useCallback, useMemo, useRef, useState } from 'react';
import { inspectStructure, type StructureFormat } from '@omnory/transform';
import { StructureTree } from './StructureTree';
import { useActions } from '../../app/ActionsContext';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';
import type { BlockProps } from './BlockContent';
import { useCollab } from '../presence/useCollab';
import { textStats } from '../miniapps/runtime/text-operations';

export function CodeBlock({ block, editing, surface }: BlockProps<'code'>) {
  const actions = useActions();
  const t = useT();
  const root = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);
  const [tree, setTree] = useState(false);
  const content = block.content;
  const collab = useCollab(block, editing);
  const structured = ['json', 'xml', 'yaml'].includes(content.language);
  const structure = useMemo(
    () =>
      tree && structured && !editing
        ? inspectStructure(content.source, content.language as StructureFormat)
        : null,
    [tree, structured, content.language, content.source, editing],
  );
  const onChange = useCallback(
    (source: string) => {
      const language =
        content.language === 'plaintext' && source.length > 16
          ? (detectLanguage(source) ?? 'plaintext')
          : content.language;
      actions.updateContent(block.id, { ...content, source, language });
    },
    [actions, block.id, content],
  );
  const onExit = useCallback(
    () => (surface === 'focus' ? useUi.getState().closeDialog() : actions.stopEditing()),
    [actions, surface],
  );
  const view = (
    <CodeView
      source={content.source}
      language={content.language}
      lineNumbers={content.lineNumbers}
    />
  );
  const focus = surface === 'focus';
  const stats = focus ? textStats(content.source) : null;
  const header = (
    <div className={`code-header${focus ? ' code-statusbar' : ''}`}>
      {editing ? (
        <select
          className="code-language"
          aria-label={t('block.language')}
          value={content.language}
          data-interactive
          onChange={(event) => {
            actions.updateContent(
              block.id,
              { ...content, language: event.target.value },
              `lang:${block.id}`,
            );
            requestAnimationFrame(() =>
              root.current?.querySelector<HTMLElement>('.cm-content')?.focus(),
            );
          }}
        >
          {LANGUAGES.map((lang) => (
            <option key={lang.id} value={lang.id}>
              {lang.label}
            </option>
          ))}
        </select>
      ) : (
        <span className="code-language-label">
          {content.filename ?? languageLabel(content.language)}
        </span>
      )}
      {structured && !editing && surface !== 'preview' && (
        <IconButton
          label={tree ? t('block.showCode') : t('block.showTree')}
          icon={tree ? <Braces size={13} /> : <ListTree size={13} />}
          size="sm"
          active={tree}
          data-interactive
          onClick={() => setTree(!tree)}
        />
      )}
      {surface !== 'preview' && (
        <IconButton
          label={copied ? t('common.copied') : t('block.copyCode')}
          icon={copied ? <Check size={13} /> : <Copy size={13} />}
          size="sm"
          data-interactive
          onClick={() => {
            void navigator.clipboard?.writeText(content.source).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1400);
            });
          }}
        />
      )}
      {stats && (
        <span className="code-stats" aria-live="polite">
          {stats.lines} {tr('tools.lines')} {stats.words} {tr('tools.words')}{' '}
          {stats.characters.toLocaleString('pt-BR')} {tr('tools.characters')}
        </span>
      )}
    </div>
  );
  return (
    <div ref={root} className="block-body block-code" data-surface={surface}>
      {!focus && header}
      {tree && structure && !structure.ok && (
        <div className="structure-error" role="status">
          <strong>{t(`structure.${structure.reason}`)}</strong>
          {structure.reason === 'syntax' && <span>{structure.message}</span>}
          <span>{t('structure.original')}</span>
        </div>
      )}
      {editing ? (
        <Suspense fallback={view}>
          <CodeEditor
            key={collab?.key ?? 'solo'}
            collab={collab}
            source={content.source}
            language={content.language}
            lineNumbers={content.lineNumbers}
            label={`${t('kinds.code')} ${languageLabel(content.language)}`}
            onChange={onChange}
            onExit={onExit}
            onSelectionText={(text) => useUi.getState().setEditSelectionText(text)}
          />
        </Suspense>
      ) : tree && structure?.ok ? (
        <StructureTree key={`${block.id}:${block.updatedAt}`} root={structure.root} />
      ) : content.source ? (
        view
      ) : (
        <p className="placeholder">{t('block.codePlaceholder')}</p>
      )}
      {focus && header}
    </div>
  );
}
