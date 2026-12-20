// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import { renderPdfPage } from './page';
vi.mock('pdfjs-dist', () => ({ AnnotationMode: { DISABLE: 0 } }));
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
it('cancels a delayed page request without attaching stale DOM and cleans up when it resolves', async () => {
  let resolve!: (page: PDFPageProxy) => void;
  const getPage = vi.fn(
    () =>
      new Promise<PDFPageProxy>((done) => {
        resolve = done;
      }),
  );
  const host = document.createElement('div'),
    cleanup = vi.fn();
  const job = renderPdfPage({ getPage } as unknown as PDFDocumentProxy, 1, host, 600, 'fit', 0);
  await vi.waitFor(() => expect(getPage).toHaveBeenCalledOnce());
  job.cancel();
  await expect(job.ready).rejects.toMatchObject({ name: 'AbortError' });
  resolve({ cleanup } as unknown as PDFPageProxy);
  await vi.waitFor(() => expect(cleanup).toHaveBeenCalledOnce());
  expect(host.children).toHaveLength(0);
});
it('bounds a stalled page request by a deadline and never attaches late canvas content', async () => {
  vi.useFakeTimers();
  const host = document.createElement('div');
  const getPage = vi.fn(() => new Promise<PDFPageProxy>(() => undefined));
  const job = renderPdfPage({ getPage } as unknown as PDFDocumentProxy, 1, host, 600, 'fit', 0);
  const rejection = expect(job.ready).rejects.toThrow('timeout');
  await vi.waitFor(() => expect(getPage).toHaveBeenCalledOnce());
  await vi.advanceTimersByTimeAsync(20000);
  await rejection;
  expect(host.children).toHaveLength(0);
});

it('passes a valid cancellation reason to the PDF.js text stream before replacing a page', async () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    {} as CanvasRenderingContext2D,
  );
  let reject!: (reason: unknown) => void;
  const reader = {
    read: vi.fn(
      () =>
        new Promise<ReadableStreamReadResult<never>>((_, fail) => {
          reject = fail;
        }),
    ),
    cancel: vi.fn(async (reason: unknown) => {
      expect(reason).toBeInstanceOf(Error);
      reject(reason);
    }),
  };
  const page = {
    rotate: 0,
    getViewport: ({ scale }: { scale: number }) => ({
      width: 612 * scale,
      height: 792 * scale,
      scale,
      userUnit: 1,
    }),
    render: () => ({ promise: Promise.resolve(), cancel: vi.fn() }),
    streamTextContent: () => ({ getReader: () => reader }),
    cleanup: vi.fn(),
  };
  const host = document.createElement('div');
  const job = renderPdfPage(
    { getPage: async () => page } as unknown as PDFDocumentProxy,
    1,
    host,
    600,
    'fit',
    0,
  );
  await vi.waitFor(() => expect(reader.read).toHaveBeenCalledOnce());
  job.cancel();
  await expect(job.ready).rejects.toMatchObject({ name: 'AbortError' });
  expect(reader.cancel).toHaveBeenCalledWith(expect.any(Error));
  expect(host.children).toHaveLength(0);
});
