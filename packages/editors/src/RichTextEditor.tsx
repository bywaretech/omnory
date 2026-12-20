import type { RichNode } from '@omnory/domain';
import { Collaboration, isChangeOrigin } from '@tiptap/extension-collaboration';
import { CollaborationCaret } from '@tiptap/extension-collaboration-caret';
import { type Editor, EditorContent, useEditor, useEditorState } from '@tiptap/react';
import { TableKit, TableCell, TableHeader } from '@tiptap/extension-table';
import StarterKit from '@tiptap/starter-kit';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Placeholder } from '@tiptap/extensions';
import { type ReactNode, useCallback, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { type CollabBinding, RICH_FIELD } from './binding';
import { FindHighlight } from './find';
import { keepSelection } from './keep-selection';
import { WIKI_TRIGGER, WikiLink, type WikiCandidate, type WikiSource } from './wiki-link';

export interface RichTextEditorProps {
  doc: RichNode;
  label: string;
  placeholder: string;
  onChange: (doc: RichNode) => void;
  onExit: () => void;
  onSelectionText?: (text: string) => void;
  onEditor?: (editor: Editor | null) => void;
  autoFocus?: 'start' | 'end' | 'all' | false;
  wiki?: WikiSource;
  collab?: CollabBinding | null;
}

interface Suggest {
  from: number;
  to: number;
  query: string;
  left: number;
  top: number;
  index: number;
  items: WikiCandidate[];
}

import { boundedTableDoc, tableSpan } from './table-attrs';

const safeCellAttributes = {
  colspan: {
    default: 1,
    parseHTML: (element: HTMLElement) => tableSpan(element.getAttribute('colspan')),
  },
  rowspan: {
    default: 1,
    parseHTML: (element: HTMLElement) => tableSpan(element.getAttribute('rowspan')),
  },
  colwidth: { default: null, parseHTML: () => null },
};

const SAFE_LINK = /^(https?:|mailto:)/i;

export function createExtensions(placeholder: string, collab?: CollabBinding | null) {
  return [
    ...(collab
      ? [
          keepSelection(collab),
          Collaboration.configure({ document: collab.doc, field: RICH_FIELD }),
          CollaborationCaret.configure({
            provider: { awareness: collab.awareness },
            user: collab.user,
          }),
        ]
      : []),
    StarterKit.configure({
      ...(collab ? { undoRedo: false as const } : {}),
      heading: { levels: [1, 2, 3] },
      trailingNode: false,
      link: {
        openOnClick: false,
        autolink: true,
        linkOnPaste: true,
        defaultProtocol: 'https',
        protocols: ['http', 'https', 'mailto'],
        isAllowedUri: (url, ctx) => SAFE_LINK.test(url) && ctx.defaultValidate(url),
        HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: null },
      },
    }),
    TableKit.configure({ table: { resizable: false }, tableCell: false, tableHeader: false }),
    TableCell.extend({ addAttributes: () => safeCellAttributes }),
    TableHeader.extend({ addAttributes: () => safeCellAttributes }),
    TaskList,
    TaskItem.configure({ nested: true }),
    Placeholder.configure({ placeholder }),
    WikiLink,
    FindHighlight,
  ];
}

export default function RichTextEditor({
  doc,
  label,
  placeholder,
  onChange,
  onExit,
  onSelectionText,
  onEditor,
  autoFocus = 'end',
  wiki,
  collab,
}: RichTextEditorProps) {
  const externalChange = useRef(false);
  useLayoutEffect(() => {
    if (!collab) return;
    const mark = (transaction: { origin: unknown }) => {
      externalChange.current = collab.external(transaction.origin);
    };
    collab.doc.on('beforeObserverCalls', mark);
    return () => collab.doc.off('beforeObserverCalls', mark);
  }, [collab]);
  const callbacks = useRef({ onChange, onExit, onSelectionText });
  callbacks.current = { onChange, onExit, onSelectionText };
  const wikiRef = useRef(wiki);
  wikiRef.current = wiki;
  const [suggest, setSuggest] = useState<Suggest | null>(null);
  const suggestRef = useRef<Suggest | null>(null);
  suggestRef.current = suggest;

  const detect = useCallback((instance: Editor) => {
    const source = wikiRef.current;
    const { selection } = instance.state;
    if (!source || !selection.empty) return setSuggest(null);
    const $from = selection.$from;
    if ($from.parent.type.spec.code) return setSuggest(null);
    const before = $from.parent.textBetween(
      Math.max(0, $from.parentOffset - 84),
      $from.parentOffset,
      undefined,
      '\ufffc',
    );
    const match = WIKI_TRIGGER.exec(before);
    if (!match) return setSuggest(null);
    const query = match[1] ?? '';
    const from = $from.pos - match[0].length;
    const coords = instance.view.coordsAtPos(from);
    const items = source.search(query).slice(0, 8);
    setSuggest((prev) => ({
      from,
      to: $from.pos,
      query,
      left: coords.left,
      top: coords.bottom + 6,
      index: prev && prev.query === query ? Math.min(prev.index, items.length) : 0,
      items,
    }));
  }, []);

  const pick = useCallback((instance: Editor, state: Suggest, index: number) => {
    const source = wikiRef.current;
    if (!source) return;
    let target: WikiCandidate | null = state.items[index] ?? null;
    if (!target && source.create && state.query.trim()) {
      const id = source.create(state.query.trim());
      if (id) target = { id, label: state.query.trim(), kind: 'text' };
    }
    if (!target) return;
    instance
      .chain()
      .focus()
      .insertContentAt({ from: state.from, to: state.to }, [
        { type: 'wikiLink', attrs: { id: target.id, label: target.label.slice(0, 200) } },
        { type: 'text', text: ' ' },
      ])
      .run();
    setSuggest(null);
  }, []);
  const editor = useEditor({
    extensions: createExtensions(placeholder, collab),
    ...(collab ? {} : { content: boundedTableDoc(doc) }),
    immediatelyRender: true,
    shouldRerenderOnTransaction: false,
    autofocus: autoFocus,
    editorProps: {
      attributes: {
        class: 'rt',
        'aria-label': label,
        'aria-multiline': 'true',
        role: 'textbox',
        spellcheck: 'true',
      },
      handleClickOn: (_view, _pos, node, _nodePos, event) => {
        if (node.type.name !== 'wikiLink' || !(event.metaKey || event.ctrlKey)) return false;
        const id = node.attrs['id'];
        if (typeof id === 'string') wikiRef.current?.open?.(id);
        return true;
      },
      handleDoubleClickOn: (_view, _pos, node) => {
        if (node.type.name !== 'wikiLink') return false;
        const id = node.attrs['id'];
        if (typeof id === 'string') wikiRef.current?.open?.(id);
        return true;
      },
      handleKeyDown: (_view, event) => {
        const active = suggestRef.current;
        const instance = editorRef.current;
        if (active && instance && !event.isComposing) {
          const total =
            active.items.length + (wikiRef.current?.create && active.query.trim() ? 1 : 0);
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            const delta = event.key === 'ArrowDown' ? 1 : -1;
            setSuggest({ ...active, index: (active.index + delta + total) % Math.max(1, total) });
            return true;
          }
          if ((event.key === 'Enter' || event.key === 'Tab') && total > 0) {
            pick(instance, active, active.index);
            return true;
          }
          if (event.key === 'Escape') {
            setSuggest(null);
            return true;
          }
        }
        if (event.key === 'Escape' && !event.isComposing) {
          callbacks.current.onExit();
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor: instance, transaction }) => {
      if (collab && isChangeOrigin(transaction) && externalChange.current) return;
      callbacks.current.onChange(instance.getJSON() as RichNode);
      detect(instance);
    },
    onBlur: () => setSuggest(null),
    onSelectionUpdate: ({ editor: instance }) => {
      if (suggestRef.current) detect(instance);
      const { from, to, empty } = instance.state.selection;
      callbacks.current.onSelectionText?.(
        empty ? '' : instance.state.doc.textBetween(from, to, '\n'),
      );
    },
  });

  const editorRef = useRef<Editor | null>(null);
  editorRef.current = editor;

  useLayoutEffect(() => {
    if (!collab || !editor) return;
    const flush = () => {
      if (editor.isDestroyed) return;
      const { domObserver } = editor.view as unknown as {
        domObserver?: { forceFlush: () => void; flush: () => void };
      };
      domObserver?.forceFlush();
      domObserver?.flush();
    };
    collab.flush = flush;
    return () => {
      if (collab.flush === flush) delete collab.flush;
    };
  }, [collab, editor]);

  useLayoutEffect(() => {
    onEditor?.(editor);
    return () => onEditor?.(null);
  }, [editor, onEditor]);

  const host = editor?.view.dom.closest('dialog') ?? document.body;
  const canCreate = Boolean(wiki?.create && suggest?.query.trim());

  return (
    <>
      <EditorContent editor={editor} className="rt-editor" />
      {suggest &&
        editor &&
        wiki &&
        createPortal(
          <div
            className="wiki-suggest"
            role="listbox"
            aria-label={wiki.labels.heading}
            style={{
              left: Math.min(suggest.left, window.innerWidth - 300),
              top: Math.min(suggest.top, window.innerHeight - 280),
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.preventDefault()}
          >
            <div className="wiki-suggest-head">{wiki.labels.heading}</div>
            {suggest.items.map((item, i) => (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={suggest.index === i}
                className="wiki-suggest-item"
                data-kind={item.kind}
                onMouseEnter={() => setSuggest({ ...suggest, index: i })}
                onClick={() => pick(editor, suggest, i)}
              >
                <span className="wiki-suggest-label">{item.label}</span>
              </button>
            ))}
            {canCreate && (
              <button
                type="button"
                role="option"
                aria-selected={suggest.index === suggest.items.length}
                className="wiki-suggest-item wiki-suggest-create"
                onMouseEnter={() => setSuggest({ ...suggest, index: suggest.items.length })}
                onClick={() => pick(editor, suggest, suggest.items.length)}
              >
                {wiki.labels.create(suggest.query.trim())}
              </button>
            )}
            {suggest.items.length === 0 && !canCreate && (
              <div className="wiki-suggest-empty">{wiki.labels.empty}</div>
            )}
          </div>,
          host,
        )}
    </>
  );
}

export interface ToolbarLabels {
  bold: string;
  italic: string;
  strike: string;
  code: string;
  link: string;
  heading1: string;
  heading2: string;
  heading3: string;
  bulletList: string;
  orderedList: string;
  taskList: string;
  quote: string;
  codeBlock: string;
  linkPrompt: string;
  table: string;
  addRow: string;
  addColumn: string;
  deleteRow: string;
  deleteColumn: string;
  deleteTable: string;
  headerRow: string;
}

export interface ToolbarIcons {
  bold: ReactNode;
  italic: ReactNode;
  strike: ReactNode;
  code: ReactNode;
  link: ReactNode;
  heading1: ReactNode;
  heading2: ReactNode;
  heading3: ReactNode;
  bulletList: ReactNode;
  orderedList: ReactNode;
  taskList: ReactNode;
  quote: ReactNode;
  codeBlock: ReactNode;
  table: ReactNode;
  addRow: ReactNode;
  addColumn: ReactNode;
  deleteRow: ReactNode;
  deleteColumn: ReactNode;
  deleteTable: ReactNode;
  headerRow: ReactNode;
}

export function FormatToolbar({
  editor,
  labels,
  icons,
  renderButton,
  requestLink,
}: {
  editor: Editor;
  labels: ToolbarLabels;
  icons: ToolbarIcons;
  renderButton: (props: {
    key: string;
    label: string;
    icon: ReactNode;
    active: boolean;
    shortcut?: string;
    onClick: () => void;
  }) => ReactNode;
  requestLink: (current: string) => Promise<string | null>;
}) {
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      strike: e.isActive('strike'),
      code: e.isActive('code'),
      link: e.isActive('link'),
      h1: e.isActive('heading', { level: 1 }),
      h2: e.isActive('heading', { level: 2 }),
      h3: e.isActive('heading', { level: 3 }),
      bullet: e.isActive('bulletList'),
      ordered: e.isActive('orderedList'),
      task: e.isActive('taskList'),
      quote: e.isActive('blockquote'),
      codeBlock: e.isActive('codeBlock'),
      table: e.isActive('table'),
      headerRow: e.isActive('tableHeader'),
    }),
  });
  const chain = () => editor.chain().focus();
  const items = [
    {
      key: 'h1',
      label: labels.heading1,
      icon: icons.heading1,
      active: state.h1,
      shortcut: 'mod+alt+1',
      run: () => chain().toggleHeading({ level: 1 }).run(),
    },
    {
      key: 'h2',
      label: labels.heading2,
      icon: icons.heading2,
      active: state.h2,
      shortcut: 'mod+alt+2',
      run: () => chain().toggleHeading({ level: 2 }).run(),
    },
    {
      key: 'h3',
      label: labels.heading3,
      icon: icons.heading3,
      active: state.h3,
      shortcut: 'mod+alt+3',
      run: () => chain().toggleHeading({ level: 3 }).run(),
    },
    { key: 'sep1' },
    {
      key: 'bold',
      label: labels.bold,
      icon: icons.bold,
      active: state.bold,
      shortcut: 'mod+b',
      run: () => chain().toggleBold().run(),
    },
    {
      key: 'italic',
      label: labels.italic,
      icon: icons.italic,
      active: state.italic,
      shortcut: 'mod+i',
      run: () => chain().toggleItalic().run(),
    },
    {
      key: 'strike',
      label: labels.strike,
      icon: icons.strike,
      active: state.strike,
      shortcut: 'mod+shift+s',
      run: () => chain().toggleStrike().run(),
    },
    {
      key: 'code',
      label: labels.code,
      icon: icons.code,
      active: state.code,
      shortcut: 'mod+e',
      run: () => chain().toggleCode().run(),
    },
    {
      key: 'link',
      label: labels.link,
      icon: icons.link,
      active: state.link,
      shortcut: 'mod+k',
      run: async () => {
        const current = String(editor.getAttributes('link')['href'] ?? '');
        const next = await requestLink(current);
        if (next === null) return;
        if (next === '') chain().extendMarkRange('link').unsetLink().run();
        else chain().extendMarkRange('link').setLink({ href: next }).run();
      },
    },
    {
      key: 'table',
      label: labels.table,
      icon: icons.table,
      active: state.table,
      run: () => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
    },
    { key: 'sep2' },
    {
      key: 'bullet',
      label: labels.bulletList,
      icon: icons.bulletList,
      active: state.bullet,
      shortcut: 'mod+shift+8',
      run: () => chain().toggleBulletList().run(),
    },
    {
      key: 'ordered',
      label: labels.orderedList,
      icon: icons.orderedList,
      active: state.ordered,
      shortcut: 'mod+shift+7',
      run: () => chain().toggleOrderedList().run(),
    },
    {
      key: 'task',
      label: labels.taskList,
      icon: icons.taskList,
      active: state.task,
      shortcut: 'mod+shift+9',
      run: () => chain().toggleTaskList().run(),
    },
    {
      key: 'quote',
      label: labels.quote,
      icon: icons.quote,
      active: state.quote,
      shortcut: 'mod+shift+b',
      run: () => chain().toggleBlockquote().run(),
    },
    {
      key: 'codeBlock',
      label: labels.codeBlock,
      icon: icons.codeBlock,
      active: state.codeBlock,
      shortcut: 'mod+alt+c',
      run: () => chain().toggleCodeBlock().run(),
    },
  ] as const;
  const tableItems = [
    { key: 'addRow', run: () => chain().addRowAfter().run() },
    { key: 'addColumn', run: () => chain().addColumnAfter().run() },
    { key: 'deleteRow', run: () => chain().deleteRow().run() },
    { key: 'deleteColumn', run: () => chain().deleteColumn().run() },
    { key: 'headerRow', run: () => chain().toggleHeaderRow().run() },
    { key: 'deleteTable', run: () => chain().deleteTable().run() },
  ] as const;
  return (
    <>
      {items.map((item) =>
        'run' in item ? (
          renderButton({
            key: item.key,
            label: item.label,
            icon: item.icon,
            active: item.active,
            shortcut: 'shortcut' in item ? item.shortcut : undefined,
            onClick: () => void item.run(),
          })
        ) : (
          <span key={item.key} className="rt-toolbar-sep" aria-hidden="true" />
        ),
      )}
      {state.table && (
        <div className="rt-table-tools" role="group" aria-label={labels.table}>
          {tableItems.map(({ key, run }) =>
            renderButton({
              key,
              label: labels[key],
              icon: icons[key],
              active: key === 'headerRow' && state.headerRow,
              onClick: run,
            }),
          )}
        </div>
      )}
    </>
  );
}

export type { Editor };
