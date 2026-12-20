import type { PDFPageProxy } from 'pdfjs-dist';
import { PDF_LIMITS } from '../pdf/geometry';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

const MAX_PAGES = 400;
const MAX_TEXT = 2_000_000;

interface PdfExtraction {
  text: string;
  pages: number;
  preview: Blob | null;
  scanned: number;
  ocrPages: number[];
  indexedPages: number;
}

const OCR_PAGE_LIMIT = 40;
const MIN_TEXT_PER_PAGE = 16;

type PageRecognizer = (image: Blob) => Promise<string>;

const MAX_PIXELS = 4_000_000;
const MAX_DIMENSION = 4096;

async function renderPage(page: PDFPageProxy, targetWidth: number): Promise<Blob | null> {
  const base = page.getViewport({ scale: 1 });
  if (![base.width, base.height].every((v) => Number.isFinite(v) && v > 0))
    throw new Error('Invalid PDF page dimensions');
  const scale = Math.min(
    3,
    targetWidth / base.width,
    MAX_DIMENSION / Math.max(base.width, base.height),
    Math.sqrt(MAX_PIXELS / (base.width * base.height)),
  );
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  try {
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: ctx, viewport }).promise;
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

export async function extractPdf(
  bytes: Uint8Array,
  recognize?: PageRecognizer,
  signal?: AbortSignal,
): Promise<PdfExtraction> {
  signal?.throwIfAborted();
  const pdfjs = await import('pdfjs-dist');
  signal?.throwIfAborted();
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const task = pdfjs.getDocument({
    data: bytes,
    enableXfa: false,
    maxImageSize: PDF_LIMITS.imagePixels,
    disableFontFace: true,
    useSystemFonts: false,
    stopAtErrors: false,
    isOffscreenCanvasSupported: false,
  });
  const abort = () => {
    void task.destroy().catch(() => undefined);
  };
  signal?.addEventListener('abort', abort, { once: true });
  try {
    const doc = await task.promise;
    signal?.throwIfAborted();
    const pages: string[] = [];
    let total = 0;
    let scanned = 0;
    const ocrPages: number[] = [];
    const count = Math.min(doc.numPages, MAX_PAGES);
    for (let n = 1; n <= count; n++) {
      if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      let text = '';
      for (const item of content.items) {
        if ('str' in item) text += item.str + (item.hasEOL ? '\n' : ' ');
      }
      text = text
        .replace(/[ \t]+\n/g, '\n')
        .replace(/[ \t]{2,}/g, ' ')
        .trim();
      if (text.length < MIN_TEXT_PER_PAGE && recognize && n <= OCR_PAGE_LIMIT) {
        const image = await renderPage(page, 1800).catch(() => null);
        if (image) {
          const recognized = await recognize(image).catch(() => '');
          if (recognized.trim().length > text.length) {
            text = recognized.trim();
            scanned++;
            ocrPages.push(n);
          }
        }
      }
      if (total + text.length > MAX_TEXT) {
        page.cleanup();
        break;
      }
      total += text.length;
      pages.push(text);
      page.cleanup();
    }
    let preview: Blob | null = null;
    try {
      signal?.throwIfAborted();
      const first = await doc.getPage(1);
      preview = await renderPage(first, 720);
      first.cleanup();
    } catch {
      preview = null;
    }
    signal?.throwIfAborted();
    return {
      text: pages.join('\f'),
      pages: doc.numPages,
      preview,
      scanned,
      ocrPages: ocrPages.filter((n) => n <= pages.length),
      indexedPages: pages.length,
    };
  } finally {
    signal?.removeEventListener('abort', abort);
    await task.destroy();
  }
}
