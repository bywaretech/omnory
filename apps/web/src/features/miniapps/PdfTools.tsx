import { useI18nStore } from '../../i18n';
import { tr } from '../../app/tr';
import type { AssetId } from '@omnory/domain';
import { Button } from '@omnory/ui';
import { ChevronDown, FileStack } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useServices } from '../../app/services';
import { useActions } from '../../app/ActionsContext';
export function PdfTools({
  assetId,
  name,
  locked,
}: {
  assetId: AssetId;
  name: string;
  locked: boolean;
}) {
  const locale = useI18nStore((state) => state.locale);
  const services = useServices(),
    actions = useActions();
  const [ranges, setRanges] = useState('');
  const [rotation, setRotation] = useState(0);
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const worker = useRef<Worker | null>(null);
  const active = useRef(true);
  const generation = useRef(0);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      worker.current?.terminate();
    };
  }, []);
  const cancel = () => {
    generation.current++;
    worker.current?.terminate();
    worker.current = null;
    setBusy(false);
  };
  const run = async () => {
    if (busy || locked) return;
    const runId = ++generation.current;
    setBusy(true);
    setError('');
    try {
      const original = await services.repository.getAsset(assetId);
      if (!original) throw new Error(tr('tools.originalUnavailable'));
      if ([original, ...files].reduce((n, f) => n + f.size, 0) > 100_000_000)
        throw new Error(tr('tools.limit100MbLimitPerOperation'));
      const inputs = await Promise.all(
        [original, ...files].map(async (f) => new Uint8Array(await f.arrayBuffer())),
      );
      if (!active.current || services.isClosed || runId !== generation.current) return;
      const job = new Worker(new URL('./pdf.worker.ts', import.meta.url), { type: 'module' });
      worker.current = job;
      job.onmessage = async (
        event: MessageEvent<{ error?: string; data?: Uint8Array<ArrayBuffer> }>,
      ) => {
        job.terminate();
        worker.current = null;
        if (!active.current || services.isClosed || runId !== generation.current) return;
        try {
          if (event.data.error || !event.data.data)
            throw new Error(event.data.error ?? tr('tools.noResult'));
          await actions.importFiles([
            new File([event.data.data], name.replace(/\.pdf$/i, '') + '-editado.pdf', {
              type: 'application/pdf',
            }),
          ]);
        } catch (e) {
          if (active.current)
            setError(e instanceof Error ? e.message : tr('tools.failedToSaveResult'));
        } finally {
          if (active.current) setBusy(false);
        }
      };
      job.onerror = () => {
        job.terminate();
        worker.current = null;
        if (active.current) {
          setError(tr('tools.processingFailedTheOriginalHasBeenPreserved'));
          setBusy(false);
        }
      };
      job.postMessage(
        { inputs, ranges, rotation, locale },
        inputs.map((b) => b.buffer),
      );
    } catch (e) {
      if (active.current) {
        setError(e instanceof Error ? e.message : tr('tools.processingFailed'));
        setBusy(false);
      }
    }
  };
  return (
    <details className="pdf-tools">
      <summary>
        <FileStack size={15} aria-hidden="true" />
        <span className="pdf-tools-title">PDF Studio</span>
        <span className="pdf-tools-hint">{tr('tools.extractRotateAndMergePagesIntoANewPdf')}</span>
        <ChevronDown size={14} aria-hidden="true" className="pdf-tools-chevron" />
      </summary>
      <div className="pdf-tools-body">
        <div className="pdf-tools-grid">
          <label className="ui-field">
            <span className="ui-label">{tr('tools.originalPagesEmptyAll')}</span>
            <input
              disabled={busy || locked}
              className="ui-input"
              placeholder="1,3-5"
              inputMode="numeric"
              value={ranges}
              onChange={(e) => setRanges(e.target.value)}
            />
          </label>
          <label className="ui-field">
            <span className="ui-label">{tr('tools.rotationAppliedToTheResult')}</span>
            <select
              className="ui-input"
              disabled={busy || locked}
              value={rotation}
              onChange={(e) => setRotation(Number(e.target.value))}
            >
              {[0, 90, 180, 270].map((n) => (
                <option key={n} value={n}>
                  {n}°
                </option>
              ))}
            </select>
          </label>
          <label className="ui-field">
            <span className="ui-label">{tr('tools.appendOtherPdfsAfterTheOriginalOptional')}</span>
            <input
              type="file"
              accept="application/pdf"
              multiple
              disabled={busy || locked}
              onChange={(e) => setFiles([...(e.target.files ?? [])])}
            />
          </label>
        </div>
        {error && (
          <p role="alert" className="ma-error">
            {error}
          </p>
        )}
        <div className="pdf-tools-footer">
          <p className="ui-hint">
            {tr('tools.theOriginalRemainsIntactEncryptedPdfsRequireAnUnprotected')}
          </p>
          {busy && <Button onClick={cancel}>{tr('tools.cancelProcessing')}</Button>}
          <Button variant="primary" disabled={busy || locked} onClick={() => void run()}>
            {busy ? 'Processando…' : tr('tools.createPdfOnBoard')}
          </Button>
        </div>
      </div>
    </details>
  );
}
