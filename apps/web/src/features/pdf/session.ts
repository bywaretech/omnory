import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { PDF_LIMITS } from './geometry';
export type PdfFailure = 'missing' | 'invalid' | 'large' | 'timeout' | 'unavailable';
export class PdfError extends Error {
  constructor(readonly reason: PdfFailure) {
    super(reason);
  }
}
export interface PasswordRequest {
  incorrect: boolean;
  submit: (password: string) => void;
}
export async function openPdf(
  blob: Blob,
  signal: AbortSignal,
  onPassword: (request: PasswordRequest | null) => void,
): Promise<{ doc: PDFDocumentProxy; dispose: () => void }> {
  signal.throwIfAborted();
  if (blob.size > PDF_LIMITS.sourceBytes) throw new PdfError('large');
  const pdfjs = await import('pdfjs-dist');
  const data = new Uint8Array(await blob.arrayBuffer());
  signal.throwIfAborted();
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const task: PDFDocumentLoadingTask = pdfjs.getDocument({
    data,
    enableXfa: false,
    maxImageSize: PDF_LIMITS.imagePixels,
    disableFontFace: true,
    useSystemFonts: true,
    isOffscreenCanvasSupported: false,
    disableAutoFetch: true,
    disableStream: true,
  });
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let rejectStop!: (reason: unknown) => void;
  const stopPromise = new Promise<never>((_, reject) => {
    rejectStop = reject;
  });
  const dispose = () => {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
    void task
      .destroy()
      .finally(() => pdfjs.TextLayer.cleanup())
      .catch(() => undefined);
  };
  const abort = () => {
    rejectStop(new DOMException('aborted', 'AbortError'));
    dispose();
  };
  const deadline = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      rejectStop(new PdfError('timeout'));
      dispose();
    }, 20000);
  };
  task.onPassword = (update: (password: string) => void, reason: number) => {
    clearTimeout(timer);
    if (stopped || signal.aborted) return;
    onPassword({
      incorrect: reason === 2,
      submit: (password) => {
        if (stopped || signal.aborted) return;
        onPassword(null);
        deadline();
        update(password);
      },
    });
  };
  signal.addEventListener('abort', abort, { once: true });
  deadline();
  if (signal.aborted) abort();
  try {
    const doc = await Promise.race([task.promise, stopPromise]);
    clearTimeout(timer);
    signal.throwIfAborted();
    return { doc, dispose };
  } catch (error) {
    dispose();
    if (signal.aborted) throw new DOMException('aborted', 'AbortError');
    throw error instanceof PdfError ? error : new PdfError('invalid');
  }
}
