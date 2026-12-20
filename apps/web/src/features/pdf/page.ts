import type { TextContent } from 'pdfjs-dist/types/src/display/api';
import type { PDFDocumentProxy, PDFPageProxy, RenderTask, TextLayer } from 'pdfjs-dist';
import { PDF_LIMITS, pdfPagePlan } from './geometry';
export interface PdfPageResult {
  text: string;
  textLimited: boolean;
  imageLimited: boolean;
}
export function renderPdfPage(
  doc: PDFDocumentProxy,
  number: number,
  host: HTMLElement,
  width: number,
  zoom: 'fit' | number,
  rotation: number,
) {
  const abort = new AbortController();
  let render: RenderTask | null = null;
  let layer: TextLayer | null = null;
  let page: PDFPageProxy | null = null;
  const canvas = document.createElement('canvas');
  const textHost = document.createElement('div');
  textHost.className = 'pdf-text-layer';
  let timer: ReturnType<typeof setTimeout>;
  let reader: ReadableStreamDefaultReader<TextContent> | null = null;
  let rejectStop!: (error: unknown) => void;
  const stopped = new Promise<never>((_, reject) => {
    rejectStop = reject;
  });
  let canceled = false;
  const cancel = () => {
    if (canceled) return;
    canceled = true;
    clearTimeout(timer);
    abort.abort();
    rejectStop(new DOMException('aborted', 'AbortError'));
    void reader?.cancel(new Error('PDF text canceled')).catch(() => undefined);
    render?.cancel();
    layer?.cancel();
    canvas.remove();
    textHost.remove();
    canvas.width = canvas.height = 0;
  };
  const ready = (async (): Promise<PdfPageResult> => {
    const pdfjs = await import('pdfjs-dist');
    abort.signal.throwIfAborted();
    page = await doc.getPage(number);
    abort.signal.throwIfAborted();
    const angle = (page.rotate + rotation) % 360;
    const base = page.getViewport({ scale: 1, rotation: angle });
    const plan = pdfPagePlan(base.width, base.height, width, zoom, devicePixelRatio);
    const viewport = page.getViewport({ scale: plan.renderScale, rotation: angle });
    const textViewport = page.getViewport({ scale: plan.cssScale, rotation: 0 });
    host.style.width = `${plan.width}px`;
    host.style.height = `${plan.height}px`;
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    canvas.style.width = `${plan.width}px`;
    canvas.style.height = `${plan.height}px`;
    canvas.setAttribute('aria-hidden', 'true');
    host.append(canvas, textHost);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('canvas unavailable');
    render = page.render({
      canvas,
      canvasContext: context,
      viewport,
      annotationMode: pdfjs.AnnotationMode.ENABLE,
      background: '#ffffff',
    });
    await render.promise;
    abort.signal.throwIfAborted();
    const text: TextContent = {
      items: [],
      styles: Object.create(null) as TextContent['styles'],
      lang: null,
    };
    reader = page.streamTextContent().getReader() as ReadableStreamDefaultReader<TextContent>;
    const strings: string[] = [];
    let length = 0;
    let textLimited = false;
    while (true) {
      const chunk = await reader.read();
      abort.signal.throwIfAborted();
      if (chunk.done) break;
      Object.assign(text.styles, chunk.value.styles);
      text.lang = chunk.value.lang;
      for (const item of chunk.value.items) {
        if ('str' in item) length += item.str.length;
        if (text.items.length >= PDF_LIMITS.textItems || length > PDF_LIMITS.textCharacters) {
          textLimited = true;
          break;
        }
        text.items.push(item);
        if ('str' in item) strings.push(item.str + (item.hasEOL ? '\n' : ' '));
      }
      if (textLimited) {
        await reader.cancel(new Error('PDF text limit'));
        break;
      }
    }
    reader = null;
    if (!textLimited) {
      textHost.style.setProperty(
        '--total-scale-factor',
        String(textViewport.scale * textViewport.userUnit),
      );
      layer = new pdfjs.TextLayer({
        textContentSource: text,
        container: textHost,
        viewport: textViewport,
      });
      textHost.style.width = `${textViewport.width}px`;
      textHost.style.height = `${textViewport.height}px`;
      const translate =
        angle === 90
          ? `translate(${plan.width}px, 0)`
          : angle === 180
            ? `translate(${plan.width}px, ${plan.height}px)`
            : angle === 270
              ? `translate(0, ${plan.height}px)`
              : '';
      textHost.style.transform = `${translate} rotate(${angle}deg)`;
      await layer.render();
    }
    abort.signal.throwIfAborted();
    return { text: strings.join('').trim(), textLimited, imageLimited: plan.limited };
  })();
  const result = Promise.race([
    ready,
    stopped,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error('PDF page timeout'));
        cancel();
      }, 20000);
    }),
  ]);
  void ready
    .finally(() => {
      page?.cleanup();
    })
    .catch(() => undefined);
  void result
    .finally(() => {
      clearTimeout(timer);
    })
    .catch(() => cancel());
  return { ready: result, cancel };
}
