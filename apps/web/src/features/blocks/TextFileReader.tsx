import type { BlockId } from '@omnory/domain';
import { CodeView, languageLabel, RichTextView } from '@omnory/editors';
import { markdownToRich } from '@omnory/transform';
import { Button, Dialog, IconButton, Segmented } from '@omnory/ui';
import { Check, Copy, Download, FileCode2, FilePenLine, Search, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useActions } from '../../app/ActionsContext';
import { useDoc, useServices } from '../../app/services';
import { formatBytes, useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { isLikelyTextBytes, languageForFilename } from '../capture/text-files';
import { downloadAsset } from './MediaBlocks';

export default function TextFileReader({ id }: { id: BlockId }) {
  const t = useT();
  const services = useServices();
  const actions = useActions();
  const block = useDoc((s) => s.blocks.get(id));
  const file = block?.content.kind === 'file' ? block.content : null;
  const assetId = file?.assetId ?? null;

  const [text, setText] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [query, setQuery] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!assetId) return;
    let alive = true;
    setLoading(true);
    setError(false);
    void services.assets
      .bytes(assetId)
      .then((bytes) => {
        if (!alive) return;
        if (!bytes || !isLikelyTextBytes(bytes)) {
          setError(true);
          setLoading(false);
          return;
        }
        const decoded = new TextDecoder('utf-8').decode(bytes);
        setText(decoded);
        setLoading(false);
        const latest = services.store.getState().blocks.get(id);
        if (latest?.content.kind === 'file' && latest.content.text === null) {
          services.commands.setDerived(id, {
            ...latest.content,
            text: decoded.slice(0, 200_000),
          });
        }
      })
      .catch(() => {
        if (alive) {
          setError(true);
          setLoading(false);
        }
      });
    return () => {
      alive = false;
    };
  }, [assetId, id, services]);

  const language = file ? languageForFilename(file.name, file.mime) : 'plaintext';
  const isMarkdown = language === 'markdown';
  const [mode, setMode] = useState<'source' | 'preview' | 'split'>('preview');
  const markdownDoc = useMemo(
    () => (isMarkdown && text !== null && mode !== 'source' ? markdownToRich(text) : null),
    [isMarkdown, text, mode],
  );
  const lineCount = useMemo(() => (text ? text.split('\n').length : 0), [text]);
  const matchCount = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || !text) return 0;
    const hay = text.toLowerCase();
    let count = 0;
    let idx = 0;
    while ((idx = hay.indexOf(q, idx)) !== -1) {
      count++;
      idx += q.length;
    }
    return count;
  }, [text, query]);

  const filteredPreview = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || !text) return null;
    return text
      .split('\n')
      .map((line, i) => ({ lineNumber: i + 1, line }))
      .filter((row) => row.line.toLowerCase().includes(q))
      .slice(0, 200);
  }, [text, query]);

  if (!block || !file) return null;

  const copyAll = async () => {
    if (!text) return;
    await navigator.clipboard?.writeText(text).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const convertToNote = () => {
    if (text === null) return;
    const createdId = actions.create({ kind: 'text', doc: markdownToRich(text) }, undefined, {
      centered: true,
    });
    useUi.getState().toast({ message: t('daily.markdown.converted'), tone: 'success' });
    useUi.getState().openDialog({ type: 'focus', id: createdId });
  };

  const convertToCodeBlock = () => {
    if (text === null) return;
    const createdId = actions.create(
      {
        kind: 'code',
        language,
        source: text,
        lineNumbers: true,
        filename: file.name,
      },
      undefined,
      { centered: true },
    );
    useUi.getState().toast({ message: t('textFile.converted'), tone: 'success' });
    useUi.getState().openDialog({ type: 'focus', id: createdId });
  };

  return (
    <Dialog
      open
      onClose={() => useUi.getState().closeDialog()}
      size="xl"
      className="docx-reader app-window"
      title={file.name}
      headerActions={
        <div className="docx-header-actions">
          <div className="docx-search-box">
            <Search size={13} aria-hidden="true" />
            <input
              type="search"
              value={query}
              placeholder={t('docx.searchPlaceholder')}
              aria-label={t('docx.searchPlaceholder')}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query.trim() && <span className="docx-match-count">{matchCount}</span>}
          </div>
          <Button
            size="sm"
            variant="ghost"
            icon={copied ? <Check size={14} /> : <Copy size={14} />}
            disabled={!text}
            onClick={() => void copyAll()}
          >
            {copied ? t('common.copied') : t('docx.copyText')}
          </Button>
          {isMarkdown && (
            <Segmented
              label={t('daily.markdown.preview')}
              value={mode}
              onChange={setMode}
              options={[
                { value: 'source', label: t('daily.markdown.source') },
                { value: 'preview', label: t('daily.markdown.preview') },
                { value: 'split', label: t('daily.markdown.split') },
              ]}
            />
          )}
          <Button
            size="sm"
            variant="ghost"
            icon={<FilePenLine size={14} />}
            disabled={text === null}
            onClick={isMarkdown ? convertToNote : convertToCodeBlock}
          >
            {isMarkdown ? t('daily.markdown.toNote') : t('textFile.toEditable')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            icon={<Download size={14} />}
            onClick={() => void downloadAsset(services, file.assetId, file.name, file.mime)}
          >
            {t('block.download')}
          </Button>
          <IconButton
            label={t('common.close')}
            icon={<X size={16} />}
            onClick={() => useUi.getState().closeDialog()}
          />
        </div>
      }
    >
      <div className="docx-meta-bar">
        <span>
          <FileCode2 size={13} aria-hidden="true" /> {languageLabel(language)} ·{' '}
          {formatBytes(t.locale, file.size)}
        </span>
        {text !== null && <span>{t('textFile.lines', { count: lineCount })}</span>}
      </div>
      <div className="docx-scroll">
        {loading && (
          <div className="docx-state" role="status">
            <span className="docx-spinner" aria-hidden="true" />
            <span>{t('common.loading')}</span>
          </div>
        )}
        {!loading && error && (
          <div className="docx-state">
            <p>{t('textFile.error')}</p>
            <Button
              size="sm"
              icon={<Download size={14} />}
              onClick={() => void downloadAsset(services, file.assetId, file.name, file.mime)}
            >
              {t('block.download')}
            </Button>
          </div>
        )}
        {!loading && !error && text !== null && markdownDoc && !query.trim() && (
          <div className="md-reader" data-mode={mode}>
            {mode === 'split' && (
              <div className="docx-paper textfile-paper md-source">
                <CodeView source={text} language={language} lineNumbers />
              </div>
            )}
            <article className="docx-paper md-preview">
              <RichTextView
                doc={markdownDoc}
                handlers={{ onOpenLink: (href) => void actions.openLink(href) }}
              />
            </article>
          </div>
        )}
        {!loading && !error && text !== null && (!markdownDoc || query.trim()) && (
          <div className="docx-paper textfile-paper">
            {filteredPreview ? (
              filteredPreview.length > 0 ? (
                <pre className="textfile-matches">
                  {filteredPreview.map((row) => (
                    <div key={row.lineNumber} className="textfile-match-row">
                      <span className="textfile-ln">{row.lineNumber}</span>
                      <code>{row.line}</code>
                    </div>
                  ))}
                </pre>
              ) : (
                <div className="docx-state">
                  <p>{t('textFile.noMatches')}</p>
                </div>
              )
            ) : (
              <CodeView source={text} language={language} lineNumbers />
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
