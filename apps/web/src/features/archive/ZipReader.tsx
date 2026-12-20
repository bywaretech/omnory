import type { BlockId } from '@omnory/domain';
import { Button, Dialog, IconButton } from '@omnory/ui';
import { Download, FileArchive, FolderOpen, PackageOpen, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useActions } from '../../app/ActionsContext';
import { useDoc, useServices } from '../../app/services';
import { formatBytes, useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { downloadAsset } from '../blocks/MediaBlocks';
import { extractZip, listZip, MAX_EXTRACT_ENTRY, type ZipEntry } from './zip';

export default function ZipReader({ id }: { id: BlockId }) {
  const t = useT();
  const services = useServices();
  const actions = useActions();
  const block = useDoc((s) => s.blocks.get(id));
  const file = block?.content.kind === 'file' ? block.content : null;
  const assetId = file?.assetId ?? null;
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [entries, setEntries] = useState<ZipEntry[] | null>(null);
  const [unsafe, setUnsafe] = useState(0);
  const [error, setError] = useState(false);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!assetId) return;
    let alive = true;
    void services.assets
      .bytes(assetId)
      .then((data) => {
        if (!alive) return;
        if (!data) throw new Error('missing');
        const listed = listZip(data);
        setBytes(data);
        setEntries(listed.entries);
        setUnsafe(listed.unsafe);
        const latest = services.store.getState().blocks.get(id);
        if (latest?.content.kind === 'file' && latest.content.text === null)
          services.commands.setDerived(id, {
            ...latest.content,
            text: listed.entries
              .map((e) => e.name)
              .join('\n')
              .slice(0, 200_000),
          });
      })
      .catch(() => alive && setError(true));
    return () => {
      alive = false;
    };
  }, [assetId, id, services]);

  const groups = useMemo(() => {
    const map = new Map<string, ZipEntry[]>();
    for (const entry of entries ?? []) {
      const dir = entry.name.includes('/') ? entry.name.slice(0, entry.name.lastIndexOf('/')) : '';
      if (!map.has(dir)) map.set(dir, []);
      map.get(dir)!.push(entry);
    }
    return [...map].sort(([a], [b]) => a.localeCompare(b));
  }, [entries]);

  if (!block || !file) return null;
  const close = () => useUi.getState().closeDialog();
  const extractable = (entries ?? []).filter((e) => e.size <= MAX_EXTRACT_ENTRY);
  const allPicked = extractable.length > 0 && extractable.every((e) => picked.has(e.name));

  const toggle = (name: string) =>
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });

  const extract = async () => {
    if (!bytes || picked.size === 0) return;
    setBusy(true);
    try {
      const files = extractZip(bytes, picked);
      close();
      await actions.importFiles(files);
      useUi.getState().toast({
        message: t('daily.zip.extracted', { count: files.length }),
        tone: 'success',
      });
    } catch {
      useUi.getState().toast({ message: t('daily.zip.failed'), tone: 'danger' });
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={close}
      size="lg"
      className="docx-reader app-window zip-reader"
      title={
        <span className="zip-title">
          <FileArchive size={16} aria-hidden="true" />
          {file.name}
        </span>
      }
      headerActions={
        <div className="docx-header-actions">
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
      footer={
        entries && entries.length > 0 ? (
          <>
            <label className="zip-select-all">
              <input
                type="checkbox"
                checked={allPicked}
                onChange={() =>
                  setPicked(allPicked ? new Set() : new Set(extractable.map((e) => e.name)))
                }
              />
              {t('daily.zip.selectAll')}
            </label>
            <span className="dialog-spacer" />
            <Button
              variant="primary"
              icon={<PackageOpen size={14} />}
              disabled={picked.size === 0 || busy}
              onClick={() => void extract()}
            >
              {picked.size > 0
                ? `${t('daily.zip.extractSelected')} (${picked.size})`
                : t('daily.zip.extract')}
            </Button>
          </>
        ) : undefined
      }
    >
      <div className="docx-meta-bar">
        <span>{formatBytes(t.locale, file.size)}</span>
        {entries && <span>{t('daily.zip.entries', { count: entries.length })}</span>}
        {unsafe > 0 && <span className="muted">{t('daily.zip.unsafe')}</span>}
      </div>
      <div className="docx-scroll zip-scroll">
        {!entries && !error && (
          <div className="docx-state" role="status">
            <span className="docx-spinner" aria-hidden="true" />
            <span>{t('common.loading')}</span>
          </div>
        )}
        {error && (
          <div className="docx-state">
            <p>{t('daily.zip.failed')}</p>
          </div>
        )}
        {entries && entries.length === 0 && (
          <div className="docx-state">
            <p>{t('daily.zip.empty')}</p>
          </div>
        )}
        {groups.map(([dir, items]) => (
          <section key={dir || '/'} className="zip-group">
            {dir && (
              <h3>
                <FolderOpen size={13} aria-hidden="true" /> {dir}
              </h3>
            )}
            <ul>
              {items.map((entry) => {
                const base = entry.name.slice(dir ? dir.length + 1 : 0);
                const tooLarge = entry.size > MAX_EXTRACT_ENTRY;
                return (
                  <li key={entry.name}>
                    <label className="zip-entry" data-disabled={tooLarge || undefined}>
                      <input
                        type="checkbox"
                        disabled={tooLarge}
                        checked={picked.has(entry.name)}
                        onChange={() => toggle(entry.name)}
                      />
                      <span className="zip-entry-name">{base}</span>
                      <span className="zip-entry-size">
                        {tooLarge
                          ? t('daily.zip.tooLarge', { size: formatBytes(t.locale, entry.size) })
                          : formatBytes(t.locale, entry.size)}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
