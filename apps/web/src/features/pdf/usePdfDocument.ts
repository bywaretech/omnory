import type { AssetId } from '@omnory/domain';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { useEffect, useState } from 'react';
import type { AppServices } from '../../app/services';
import { openPdf, PdfError, type PasswordRequest, type PdfFailure } from './session';
type Loaded = { key: string; doc: PDFDocumentProxy };
export function usePdfDocument(services: AppServices, assetId: AssetId) {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failure, setFailure] = useState<{ key: string; reason: PdfFailure } | null>(null);
  const [password, setPassword] = useState<{ key: string; request: PasswordRequest } | null>(null);
  const key = `${assetId}:${attempt}`;
  useEffect(() => {
    const abort = new AbortController();
    let dispose: (() => void) | null = null;
    const stop = () => {
      abort.abort();
      dispose?.();
    };
    services.signal.addEventListener('abort', stop, { once: true });
    if (services.signal.aborted) stop();
    void services.repository
      .getAsset(assetId)
      .then(async (blob) => {
        if (abort.signal.aborted) return;
        if (!blob) throw new PdfError('missing');
        const session = await openPdf(blob, abort.signal, (request) => {
          if (!abort.signal.aborted) setPassword(request ? { key, request } : null);
        });
        dispose = session.dispose;
        if (abort.signal.aborted) {
          dispose();
          return;
        }
        setLoaded({ key, doc: session.doc });
      })
      .catch((error: unknown) => {
        if (!abort.signal.aborted) {
          setPassword(null);
          setFailure({ key, reason: error instanceof PdfError ? error.reason : 'unavailable' });
        }
      });
    return () => {
      services.signal.removeEventListener('abort', stop);
      stop();
    };
  }, [assetId, key, services]);
  return {
    doc: loaded?.key === key ? loaded.doc : null,
    error: failure?.key === key ? failure.reason : null,
    password: password?.key === key ? password.request : null,
    retry: () => setAttempt((v) => v + 1),
  };
}
