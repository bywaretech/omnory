import { classHighlighter, highlightTree } from '@lezer/highlight';
import { memo, type ReactNode, useEffect, useState } from 'react';
import { loadLanguage } from './languages';

const MAX_HIGHLIGHT = 60_000;

function segments(source: string, parser: { parse(input: string): unknown } | null): ReactNode[] {
  if (!parser || source.length > MAX_HIGHLIGHT) return [source];
  const tree = parser.parse(source) as Parameters<typeof highlightTree>[0];
  const out: ReactNode[] = [];
  let cursor = 0;
  highlightTree(tree, classHighlighter, (from, to, classes) => {
    if (from > cursor) out.push(source.slice(cursor, from));
    out.push(
      <span key={from} className={classes}>
        {source.slice(from, to)}
      </span>,
    );
    cursor = to;
  });
  if (cursor < source.length) out.push(source.slice(cursor));
  return out;
}

export const CodeView = memo(function CodeView({
  source,
  language,
  lineNumbers,
}: {
  source: string;
  language: string;
  lineNumbers?: boolean;
}) {
  const [parser, setParser] = useState<{ parse(input: string): unknown } | null>(null);
  useEffect(() => {
    let alive = true;
    void loadLanguage(language).then((support) => {
      if (!alive) return;
      const lang = support && 'language' in support ? support.language : support;
      setParser(
        lang ? (lang as unknown as { parser: { parse(input: string): unknown } }).parser : null,
      );
    });
    return () => {
      alive = false;
    };
  }, [language]);
  const lines = lineNumbers ? source.split('\n').length : 0;
  return (
    <div className="code-view" data-line-numbers={lineNumbers || undefined}>
      {lineNumbers && (
        <div className="code-gutter" aria-hidden="true">
          {Array.from({ length: lines }, (_, i) => (
            <span key={i}>{i + 1}</span>
          ))}
        </div>
      )}
      <pre>
        <code>{segments(source || ' ', parser)}</code>
      </pre>
    </div>
  );
});
