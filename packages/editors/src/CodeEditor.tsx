import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { bracketMatching, indentOnInput, syntaxHighlighting } from '@codemirror/language';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { Compartment, EditorState } from '@codemirror/state';
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from '@codemirror/view';
import { classHighlighter } from '@lezer/highlight';
import { useEffect, useRef } from 'react';
import { yCollab, ySyncAnnotation, yUndoManagerKeymap } from 'y-codemirror.next';
import * as Y from 'yjs';
import { type CollabBinding, CODE_FIELD } from './binding';
import { loadLanguage } from './languages';

export interface CodeEditorProps {
  source: string;
  language: string;
  lineNumbers: boolean;
  label: string;
  onChange: (source: string) => void;
  onExit: () => void;
  onSelectionText?: (text: string) => void;
  autoFocus?: boolean;
  collab?: CollabBinding | null;
}

const theme = EditorView.theme({
  '&': { backgroundColor: 'transparent', fontSize: '12.5px' },
  '&.cm-focused': { outline: 'none' },
  '.cm-content': { fontFamily: 'var(--font-mono)', padding: '0', caretColor: 'var(--accent)' },
  '.cm-line': { padding: '0' },
  '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.6', overflow: 'visible' },
  '.cm-gutters': {
    backgroundColor: 'transparent',
    border: 'none',
    color: 'var(--text-3)',
    paddingRight: '8px',
  },
  '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--accent) 6%, transparent)' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--text-2)' },
  '.cm-cursor': { borderLeftColor: 'var(--accent)', borderLeftWidth: '2px' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': {
    backgroundColor: 'color-mix(in srgb, var(--accent) 22%, transparent) !important',
  },
  '.cm-selectionMatch': { backgroundColor: 'color-mix(in srgb, var(--accent) 12%, transparent)' },
  '.cm-matchingBracket': {
    backgroundColor: 'color-mix(in srgb, var(--accent) 18%, transparent)',
    outline: 'none',
  },
});

export default function CodeEditor({
  source,
  language,
  lineNumbers: showLines,
  label,
  onChange,
  onExit,
  onSelectionText,
  autoFocus = true,
  collab,
}: CodeEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const languageSlot = useRef(new Compartment());
  const gutterSlot = useRef(new Compartment());
  const callbacks = useRef({ onChange, onExit, onSelectionText });
  callbacks.current = { onChange, onExit, onSelectionText };

  useEffect(() => {
    let external = false;
    const mark = (transaction: { origin: unknown }) => {
      external = collab?.external(transaction.origin) ?? false;
    };
    collab?.doc.on('beforeObserverCalls', mark);
    const text = collab?.doc.getText(CODE_FIELD);
    const undoManager = text ? new Y.UndoManager(text) : null;
    collab?.awareness.setLocalStateField('user', {
      ...collab.user,
      colorLight: `${collab.user.color}33`,
    });
    const state = EditorState.create({
      doc: text ? text.toString() : source,
      extensions: [
        text && undoManager ? yCollab(text, collab!.awareness, { undoManager }) : history(),
        drawSelection(),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        syntaxHighlighting(classHighlighter),
        gutterSlot.current.of(showLines ? [lineNumbers(), highlightActiveLineGutter()] : []),
        languageSlot.current.of([]),
        keymap.of([
          { key: 'Escape', run: () => (callbacks.current.onExit(), true) },
          ...closeBracketsKeymap,
          ...defaultKeymap,
          ...(text ? yUndoManagerKeymap : historyKeymap),
          ...searchKeymap,
          indentWithTab,
        ]),
        EditorView.contentAttributes.of({
          'aria-label': label,
          spellcheck: 'false',
          autocapitalize: 'off',
          autocorrect: 'off',
        }),
        EditorView.updateListener.of((update) => {
          const fromElsewhere =
            external && update.transactions.some((t) => t.annotation(ySyncAnnotation));
          if (update.docChanged && !fromElsewhere)
            callbacks.current.onChange(update.state.doc.toString());
          if (update.selectionSet) {
            const range = update.state.selection.main;
            callbacks.current.onSelectionText?.(
              range.empty ? '' : update.state.sliceDoc(range.from, range.to),
            );
          }
        }),
        theme,
      ],
    });
    const editor = new EditorView({ state, parent: host.current! });
    view.current = editor;
    if (autoFocus) {
      editor.focus();
      editor.dispatch({ selection: { anchor: editor.state.doc.length } });
    }
    return () => {
      editor.destroy();
      view.current = null;
      undoManager?.destroy();
      collab?.doc.off('beforeObserverCalls', mark);
      collab?.awareness.setLocalStateField('cursor', null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let alive = true;
    void loadLanguage(language).then((support) => {
      if (alive && view.current)
        view.current.dispatch({ effects: languageSlot.current.reconfigure(support ?? []) });
    });
    return () => {
      alive = false;
    };
  }, [language]);

  useEffect(() => {
    view.current?.dispatch({
      effects: gutterSlot.current.reconfigure(
        showLines ? [lineNumbers(), highlightActiveLineGutter()] : [],
      ),
    });
  }, [showLines]);

  useEffect(() => {
    const editor = view.current;
    if (!collab && editor && editor.state.doc.toString() !== source && !editor.hasFocus) {
      editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: source } });
    }
  }, [source, collab]);

  return <div ref={host} className="code-editor" />;
}
