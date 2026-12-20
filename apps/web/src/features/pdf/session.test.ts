import { afterEach, expect, it, vi } from 'vitest';
import { getDocument, TextLayer } from 'pdfjs-dist';
import { openPdf, type PasswordRequest } from './session';
import { PDF_LIMITS } from './geometry';
vi.mock('pdfjs-dist', () => ({
  getDocument: vi.fn(),
  GlobalWorkerOptions: { workerSrc: '' },
  TextLayer: { cleanup: vi.fn() },
}));
function task() {
  let resolve!: (doc: unknown) => void;
  const promise = new Promise((resolveDoc) => {
    resolve = resolveDoc;
  });
  const value = {
    promise,
    destroy: vi.fn(async () => undefined),
    onPassword: null as ((update: (password: string) => void, reason: number) => void) | null,
  };
  vi.mocked(getDocument).mockReturnValue(value as never);
  return { value, resolve };
}
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});
it('destroys a loaded PDF exactly once when its lifetime ends', async () => {
  const t = task(),
    abort = new AbortController();
  const job = openPdf(new Blob(['pdf']), abort.signal, vi.fn());
  await vi.waitFor(() => expect(getDocument).toHaveBeenCalledOnce());
  const doc = { numPages: 2 };
  t.resolve(doc);
  const session = await job;
  expect(session.doc).toBe(doc);
  abort.abort();
  session.dispose();
  expect(t.value.destroy).toHaveBeenCalledOnce();
  await vi.waitFor(() => expect(TextLayer.cleanup).toHaveBeenCalledOnce());
});
it('cancels document loading immediately and rejects even when the engine does not settle', async () => {
  const t = task(),
    abort = new AbortController();
  const job = openPdf(new Blob(['pdf']), abort.signal, vi.fn());
  await vi.waitFor(() => expect(getDocument).toHaveBeenCalledOnce());
  abort.abort();
  await expect(job).rejects.toMatchObject({ name: 'AbortError' });
  expect(t.value.destroy).toHaveBeenCalledOnce();
});
it('pauses the opening deadline for a user password and never persists it', async () => {
  vi.useFakeTimers();
  const t = task(),
    abort = new AbortController();
  let request: PasswordRequest | null = null;
  const callback = vi.fn((next: PasswordRequest | null) => {
    request = next;
  });
  const job = openPdf(new Blob(['pdf']), abort.signal, callback);
  await vi.waitFor(() => expect(getDocument).toHaveBeenCalledOnce());
  const update = vi.fn(() => t.resolve({ numPages: 1 }));
  t.value.onPassword!(update, 2);
  expect(request).toMatchObject({ incorrect: true });
  await vi.advanceTimersByTimeAsync(60000);
  expect(t.value.destroy).not.toHaveBeenCalled();
  (request as PasswordRequest | null)?.submit('local-only');
  expect(update).toHaveBeenCalledWith('local-only');
  expect(callback).toHaveBeenLastCalledWith(null);
  (await job).dispose();
  expect(t.value.destroy).toHaveBeenCalledOnce();
});
it('rejects an oversized source before loading the engine', async () => {
  const blob = { size: PDF_LIMITS.sourceBytes + 1 } as Blob;
  await expect(openPdf(blob, new AbortController().signal, vi.fn())).rejects.toMatchObject({
    reason: 'large',
  });
  expect(getDocument).not.toHaveBeenCalled();
});
it('terminates document loading at the deadline', async () => {
  vi.useFakeTimers();
  const t = task();
  const job = openPdf(new Blob(['pdf']), new AbortController().signal, vi.fn());
  const rejection = expect(job).rejects.toMatchObject({ reason: 'timeout' });
  await vi.waitFor(() => expect(getDocument).toHaveBeenCalledOnce());
  await vi.advanceTimersByTimeAsync(20000);
  await rejection;
  expect(t.value.destroy).toHaveBeenCalledOnce();
});
