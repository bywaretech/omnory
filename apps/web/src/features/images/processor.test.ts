import type * as RasterModule from './raster';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ImageTransformOptions } from '@omnory/transform';
import { processImage } from './processor';
import { renderInDocument } from './raster';

vi.mock('./raster', async (importOriginal) => {
  const original = await importOriginal<typeof RasterModule>();
  return { ...original, renderInDocument: vi.fn(async () => new Blob(['fallback'])) };
});

class JobWorker {
  static current: JobWorker;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  terminate = vi.fn();
  postMessage = vi.fn();
  constructor() {
    JobWorker.current = this;
  }
}
const options: ImageTransformOptions = {
  width: 40,
  height: 30,
  mime: 'image/png',
  quality: 0.9,
  background: '#ffffff',
  crop: null,
};
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('image jobs', () => {
  it('terminates the worker after a result without falling back', async () => {
    vi.stubGlobal('Worker', JobWorker);
    const output = new Blob(['encoded'], { type: 'image/png' });
    const job = processImage(new Blob(), options);
    JobWorker.current.onmessage?.({ data: { ok: true, blob: output } } as MessageEvent);
    expect(await job).toBe(output);
    expect(JobWorker.current.terminate).toHaveBeenCalledOnce();
    expect(renderInDocument).not.toHaveBeenCalled();
  });
  it('cancels immediately and does not decode on the main thread after cancellation', async () => {
    vi.stubGlobal('Worker', JobWorker);
    const abort = new AbortController();
    const job = processImage(new Blob(), options, abort.signal);
    abort.abort();
    await expect(job).rejects.toMatchObject({ name: 'AbortError' });
    expect(JobWorker.current.terminate).toHaveBeenCalledOnce();
    expect(renderInDocument).not.toHaveBeenCalled();
  });
  it('falls back on an unavailable worker but keeps encoder failure explicit', async () => {
    vi.stubGlobal('Worker', JobWorker);
    const fallback = processImage(new Blob(), options);
    JobWorker.current.onmessage?.({ data: { ok: false, reason: 'unavailable' } } as MessageEvent);
    expect(await (await fallback).text()).toBe('fallback');
    const unsupported = processImage(new Blob(), options);
    JobWorker.current.onmessage?.({ data: { ok: false, reason: 'unsupported' } } as MessageEvent);
    await expect(unsupported).rejects.toMatchObject({ reason: 'unsupported' });
    expect(renderInDocument).toHaveBeenCalledOnce();
  });
  it('terminates a stalled worker at the deadline without decoding again', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('Worker', JobWorker);
    const job = processImage(new Blob(), options);
    const rejection = expect(job).rejects.toMatchObject({ reason: 'timeout' });
    await vi.advanceTimersByTimeAsync(30000);
    await rejection;
    expect(JobWorker.current.terminate).toHaveBeenCalledOnce();
    expect(renderInDocument).not.toHaveBeenCalled();
  });
});
