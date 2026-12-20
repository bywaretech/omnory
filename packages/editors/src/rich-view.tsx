import type { RichMark, RichNode } from '@omnory/domain';
import { Fragment, memo, type ReactNode } from 'react';
import { CodeView } from './CodeView';

export interface RichViewHandlers {
  onToggleTask?: (path: number[]) => void;
  onOpenLink?: (href: string) => void;
  onOpenBlock?: (id: string) => void;
  resolveBlock?: (id: string) => string | null;
}

function safeHref(href: unknown): string | null {
  if (typeof href !== 'string') return null;
  return /^(https?:|mailto:)/i.test(href.trim()) ? href.trim() : null;
}

function withMarks(
  text: ReactNode,
  marks: readonly RichMark[] | undefined,
  handlers: RichViewHandlers,
  key: string,
): ReactNode {
  let node = text;
  for (const mark of marks ?? []) {
    switch (mark.type) {
      case 'bold':
        node = <strong>{node}</strong>;
        break;
      case 'italic':
        node = <em>{node}</em>;
        break;
      case 'strike':
        node = <s>{node}</s>;
        break;
      case 'underline':
        node = <u>{node}</u>;
        break;
      case 'code':
        node = <code>{node}</code>;
        break;
      case 'link': {
        const href = safeHref(mark.attrs?.['href']);
        node = href ? (
          <a
            href={href}
            rel="noopener noreferrer nofollow"
            target="_blank"
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              handlers.onOpenLink?.(href);
            }}
            onPointerDown={(event) => event.stopPropagation()}
          >
            {node}
          </a>
        ) : (
          node
        );
        break;
      }
    }
  }
  return <Fragment key={key}>{node}</Fragment>;
}

function render(node: RichNode, path: number[], handlers: RichViewHandlers): ReactNode {
  const key = path.join('.');
  const children = () =>
    (node.content ?? []).map((child, i) => render(child, [...path, i], handlers));
  switch (node.type) {
    case 'doc':
      return <Fragment key={key}>{children()}</Fragment>;
    case 'paragraph':
      return <p key={key}>{node.content?.length ? children() : <br />}</p>;
    case 'heading': {
      const level = Math.min(3, Math.max(1, Number(node.attrs?.['level'] ?? 1)));
      const Tag = `h${level}` as 'h1' | 'h2' | 'h3';
      return <Tag key={key}>{children()}</Tag>;
    }
    case 'table':
      return (
        <div key={key} className="tableWrapper">
          <table>
            <tbody>{children()}</tbody>
          </table>
        </div>
      );
    case 'tableRow':
      return <tr key={key}>{children()}</tr>;
    case 'tableCell':
    case 'tableHeader': {
      const Cell = node.type === 'tableHeader' ? 'th' : 'td';
      const span = (value: unknown) =>
        typeof value === 'number' && Number.isInteger(value)
          ? Math.max(1, Math.min(100, value))
          : 1;
      return (
        <Cell
          key={key}
          colSpan={span(node.attrs?.['colspan'])}
          rowSpan={span(node.attrs?.['rowspan'])}
          scope={Cell === 'th' ? 'col' : undefined}
        >
          {children()}
        </Cell>
      );
    }
    case 'bulletList':
      return <ul key={key}>{children()}</ul>;
    case 'orderedList':
      return (
        <ol key={key} start={Number(node.attrs?.['start'] ?? 1)}>
          {children()}
        </ol>
      );
    case 'listItem':
      return <li key={key}>{children()}</li>;
    case 'taskList':
      return (
        <ul key={key} data-type="taskList">
          {children()}
        </ul>
      );
    case 'taskItem': {
      const checked = Boolean(node.attrs?.['checked']);
      return (
        <li key={key} data-type="taskItem" data-checked={checked}>
          <label onPointerDown={(e) => e.stopPropagation()}>
            <input
              type="checkbox"
              checked={checked}
              onChange={() => handlers.onToggleTask?.(path)}
              disabled={!handlers.onToggleTask}
            />
            <span />
          </label>
          <div>{children()}</div>
        </li>
      );
    }
    case 'blockquote':
      return <blockquote key={key}>{children()}</blockquote>;
    case 'codeBlock':
      return (
        <div key={key} className="rt-code">
          <CodeView
            source={(node.content ?? []).map((c) => c.text ?? '').join('')}
            language={String(node.attrs?.['language'] ?? 'plaintext')}
          />
        </div>
      );
    case 'horizontalRule':
      return <hr key={key} />;
    case 'hardBreak':
      return <br key={key} />;
    case 'wikiLink': {
      const id = typeof node.attrs?.['id'] === 'string' ? (node.attrs['id'] as string) : null;
      const stored = String(node.attrs?.['label'] ?? '');
      const live = id && handlers.resolveBlock ? handlers.resolveBlock(id) : stored;
      const missing = live === null;
      return (
        <button
          key={key}
          type="button"
          className="wiki-link"
          data-missing={missing || undefined}
          disabled={!id || missing || !handlers.onOpenBlock}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            if (id) handlers.onOpenBlock?.(id);
          }}
        >
          {live || stored}
        </button>
      );
    }
    case 'text':
      return withMarks(node.text ?? '', node.marks, handlers, key);
    default:
      return node.content ? <Fragment key={key}>{children()}</Fragment> : null;
  }
}

export const RichTextView = memo(function RichTextView({
  doc,
  handlers = {},
}: {
  doc: RichNode;
  handlers?: RichViewHandlers;
}) {
  return <div className="rt">{render(doc, [], handlers)}</div>;
});

export function toggleTaskAt(doc: RichNode, path: readonly number[]): RichNode {
  if (path.length === 0)
    return { ...doc, attrs: { ...doc.attrs, checked: !doc.attrs?.['checked'] } };
  const [head, ...rest] = path;
  return {
    ...doc,
    content: (doc.content ?? []).map((child, i) =>
      i === head ? toggleTaskAt(child, rest) : child,
    ),
  };
}
