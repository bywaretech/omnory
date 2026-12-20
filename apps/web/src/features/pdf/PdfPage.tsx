import type { PDFDocumentProxy } from 'pdfjs-dist';
import { useEffect, useRef, useState } from 'react';
import { Button, Callout } from '@omnory/ui';
import { useT } from '../../i18n';
import { renderPdfPage, type PdfPageResult } from './page';
export function PdfPage({
  doc,
  number,
  zoom,
  rotation,
  ocrText,
}: {
  doc: PDFDocumentProxy;
  number: number;
  zoom: 'fit' | number;
  rotation: number;
  ocrText: string;
}) {
  const t = useT();
  const scroll = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [attempt, setAttempt] = useState(0);
  const [textView, setTextView] = useState(false);
  const [state, setState] = useState<{ key: string; value: PdfPageResult } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const key = `${number}:${width}:${zoom}:${rotation}:${attempt}`;
  const result = state?.key === key ? state.value : null;
  useEffect(() => {
    const element = scroll.current!;
    const observer = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w) setWidth(Math.max(160, Math.round(w)));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const job = renderPdfPage(doc, number, host.current!, width, zoom, rotation);
    let alive = true;
    scroll.current?.scrollTo(0, 0);
    void job.ready
      .then((value) => {
        if (alive) setState({ key, value });
      })
      .catch(() => {
        if (alive) setFailed(key);
      });
    return () => {
      alive = false;
      job.cancel();
    };
  }, [doc, key, number, rotation, width, zoom]);
  const text = result?.text || ocrText;
  return (
    <>
      <div className="pdf-page-status">
        {!result && failed !== key && (
          <span role="status">{t('pdf.rendering', { page: number })}</span>
        )}
        {result?.imageLimited && <span>{t('pdf.resolution')}</span>}
        {result?.textLimited && <span>{t('pdf.textLimit')}</span>}
        {result && !result.text && ocrText && <span className="badge">{t('search.via.ocr')}</span>}
        {result && !text && <span>{t('pdf.noText')}</span>}
        <Button
          size="sm"
          disabled={!result || !text}
          aria-pressed={textView}
          onClick={() => setTextView((v) => !v)}
        >
          {textView ? t('pdf.showPage') : t('pdf.showText')}
        </Button>
      </div>
      {failed === key && (
        <Callout tone="danger">
          {t('pdf.pageError')}{' '}
          <Button size="sm" onClick={() => setAttempt((v) => v + 1)}>
            {t('common.retry')}
          </Button>
        </Callout>
      )}
      <div className="pdf-page-scroll" ref={scroll} data-scroll-inside>
        <div
          className="pdf-paper"
          ref={host}
          hidden={textView || failed === key}
          aria-label={t('pdf.pageContent', { page: number })}
        />
        {textView && (
          <pre
            className="pdf-page-text"
            tabIndex={0}
            aria-label={t('pdf.pageText', { page: number })}
          >
            {text}
          </pre>
        )}
      </div>
    </>
  );
}
