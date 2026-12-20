import type { BlockId } from '@omnory/domain';
import { Button, Dialog, IconButton } from '@omnory/ui';
import { Check, Copy, Download, FilePenLine, FileText, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useActions } from '../../app/ActionsContext';
import { useDoc, useServices } from '../../app/services';
import { formatBytes, useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { downloadAsset } from '../blocks/MediaBlocks';
import { docxToRichDoc, parseDocxBytes, type DocxRun, type ParsedDocx } from './docx-parser';

function highlightText(text: string, query: string): React.ReactNode {
  if (!query.trim()) return text;
  const escaped = query.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = text.split(new RegExp(`(${escaped})`, 'gi'));
  return parts.map((part, i) =>
    part.toLowerCase() === query.trim().toLowerCase() ? (
      <mark key={i} className="docx-mark">
        {part}
      </mark>
    ) : (
      <span key={i}>{part}</span>
    ),
  );
}

function renderRuns(runs: readonly DocxRun[], query: string) {
  return runs.map((run, i) => {
    let node: React.ReactNode = highlightText(run.text, query);
    if (run.code) node = <code>{node}</code>;
    if (run.bold) node = <strong>{node}</strong>;
    if (run.italic) node = <em>{node}</em>;
    if (run.underline) node = <u>{node}</u>;
    if (run.strike) node = <s>{node}</s>;
    if (run.href) {
      node = (
        <a href={run.href} target="_blank" rel="noopener noreferrer">
          {node}
        </a>
      );
    }
    return <span key={i}>{node}</span>;
  });
}

export default function DocxReader({ id }: { id: BlockId }) {
  const t = useT();
  const services = useServices();
  const actions = useActions();
  const block = useDoc((s) => s.blocks.get(id));
  const [parsed, setParsed] = useState<ParsedDocx | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [query, setQuery] = useState('');
  const [copied, setCopied] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  const file = block?.content.kind === 'file' ? block.content : null;
  const assetId = file?.assetId ?? null;

  useEffect(() => {
    if (!assetId) return;
    let alive = true;
    let urlsToRevoke: string[] = [];
    setLoading(true);
    setError(false);
    void services.assets
      .bytes(assetId)
      .then((bytes) => {
        if (!alive) return;
        if (!bytes) {
          setError(true);
          setLoading(false);
          return;
        }
        const doc = parseDocxBytes(bytes, { includeImages: true });
        urlsToRevoke = doc.objectUrls;
        setParsed(doc);
        setLoading(false);
        const latest = services.store.getState().blocks.get(id);
        if (latest?.content.kind === 'file' && latest.content.text === null && doc.plainText) {
          services.commands.setDerived(id, { ...latest.content, text: doc.plainText });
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
      for (const u of urlsToRevoke) URL.revokeObjectURL(u);
    };
  }, [assetId, id, services]);

  const matchCount = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || !parsed?.plainText) return 0;
    const hay = parsed.plainText.toLowerCase();
    let count = 0;
    let idx = 0;
    while ((idx = hay.indexOf(q, idx)) !== -1) {
      count++;
      idx += q.length;
    }
    return count;
  }, [parsed, query]);

  if (!block || !file) return null;

  const copyAll = async () => {
    if (!parsed?.plainText) return;
    await navigator.clipboard?.writeText(parsed.plainText).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const convertToNote = () => {
    if (!parsed) return;
    const doc = docxToRichDoc(parsed);
    const createdId = actions.create({ kind: 'text', doc, presentation: 'writer' }, undefined, {
      centered: true,
    });
    useUi.getState().toast({ message: t('docx.converted'), tone: 'success' });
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
              ref={searchRef}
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
            disabled={!parsed?.plainText}
            onClick={() => void copyAll()}
          >
            {copied ? t('common.copied') : t('docx.copyText')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            icon={<FilePenLine size={14} />}
            disabled={!parsed || parsed.blocks.length === 0}
            onClick={convertToNote}
          >
            {t('docx.toNote')}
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
          <FileText size={13} aria-hidden="true" /> Word (.docx) ·{' '}
          {formatBytes(t.locale, file.size)}
        </span>
        {parsed && (
          <span>{t('docx.stats', { words: parsed.wordCount, blocks: parsed.paragraphCount })}</span>
        )}
      </div>
      <div className="docx-scroll">
        {loading && (
          <div className="docx-state" role="status">
            <span className="docx-spinner" aria-hidden="true" />
            <span>{t('docx.loading')}</span>
          </div>
        )}
        {!loading && error && (
          <div className="docx-state docx-state-error">
            <p>{t('docx.error')}</p>
            <Button
              size="sm"
              icon={<Download size={14} />}
              onClick={() => void downloadAsset(services, file.assetId, file.name, file.mime)}
            >
              {t('block.download')}
            </Button>
          </div>
        )}
        {!loading && !error && parsed && parsed.blocks.length === 0 && (
          <div className="docx-state">
            <p>{t('docx.empty')}</p>
          </div>
        )}
        {!loading && !error && parsed && parsed.blocks.length > 0 && (
          <article className="docx-paper">
            {parsed.blocks.map((item, idx) => {
              if (item.kind === 'heading') {
                const Tag =
                  item.level === 1
                    ? 'h1'
                    : item.level === 2
                      ? 'h2'
                      : item.level === 3
                        ? 'h3'
                        : 'h4';
                return <Tag key={idx}>{renderRuns(item.runs, query)}</Tag>;
              }
              if (item.kind === 'list-item') {
                return (
                  <p
                    key={idx}
                    className="docx-list-item"
                    data-ordered={item.ordered || undefined}
                    style={{ paddingLeft: `${20 + item.level * 18}px` }}
                  >
                    <span className="docx-bullet" aria-hidden="true">
                      {item.ordered ? '•' : '•'}
                    </span>
                    <span>{renderRuns(item.runs, query)}</span>
                  </p>
                );
              }
              if (item.kind === 'table') {
                return (
                  <div key={idx} className="docx-table-wrap">
                    <table className="docx-table">
                      <tbody>
                        {item.rows.map((row, ri) => (
                          <tr key={ri}>
                            {row.map((cell, ci) =>
                              ri === 0 ? (
                                <th key={ci}>{highlightText(cell, query)}</th>
                              ) : (
                                <td key={ci}>{highlightText(cell, query)}</td>
                              ),
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                );
              }
              return (
                <div key={idx} className="docx-paragraph-wrap">
                  {item.runs.length > 0 && <p>{renderRuns(item.runs, query)}</p>}
                  {item.images?.map((img, ii) => (
                    <figure key={ii} className="docx-figure">
                      <img src={img.src} alt={img.alt} />
                    </figure>
                  ))}
                </div>
              );
            })}
          </article>
        )}
      </div>
    </Dialog>
  );
}
