import { Extension } from '@tiptap/core';
import type { Node as PmNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Editor } from '@tiptap/react';

export interface FindState {
  term: string;
  matchCase: boolean;
  current: number;
}

export interface FindRange {
  from: number;
  to: number;
}

const key = new PluginKey<FindState>('omnory-find');
const MAX_MATCHES = 2000;

export function findRanges(doc: PmNode, term: string, matchCase: boolean): FindRange[] {
  if (!term) return [];
  const needle = matchCase ? term : term.toLocaleLowerCase();
  const out: FindRange[] = [];
  doc.descendants((node, pos) => {
    if (out.length >= MAX_MATCHES) return false;
    if (!node.isTextblock) return true;
    let text = '';
    const offsets: number[] = [];
    node.forEach((child, offset) => {
      if (child.isText) {
        for (let i = 0; i < child.text!.length; i++) offsets.push(pos + 1 + offset + i);
        text += child.text;
      } else {
        offsets.push(-1);
        text += '￼';
      }
    });
    const hay = matchCase ? text : text.toLocaleLowerCase();
    let index = hay.indexOf(needle);
    while (index !== -1 && out.length < MAX_MATCHES) {
      const from = offsets[index]!;
      const last = offsets[index + needle.length - 1]!;
      if (from >= 0 && last >= 0) out.push({ from, to: last + 1 });
      index = hay.indexOf(needle, index + Math.max(1, needle.length));
    }
    return false;
  });
  return out;
}

export const FindHighlight = Extension.create({
  name: 'omnoryFind',
  addProseMirrorPlugins() {
    return [
      new Plugin<FindState>({
        key,
        state: {
          init: () => ({ term: '', matchCase: false, current: 0 }),
          apply: (tr, value) => tr.getMeta(key) ?? value,
        },
        props: {
          decorations(state) {
            const find = key.getState(state);
            if (!find?.term) return null;
            const ranges = findRanges(state.doc, find.term, find.matchCase);
            return DecorationSet.create(
              state.doc,
              ranges.map((r, i) =>
                Decoration.inline(r.from, r.to, {
                  class: i === find.current ? 'rt-match rt-match-current' : 'rt-match',
                }),
              ),
            );
          },
        },
      }),
    ];
  },
});

export function setFind(editor: Editor, state: FindState): FindRange[] {
  const view = editor.view;
  view.dispatch(view.state.tr.setMeta(key, state));
  return findRanges(view.state.doc, state.term, state.matchCase);
}

export function revealMatch(editor: Editor, range: FindRange | undefined) {
  if (!range) return;
  const view = editor.view;
  const dom = view.domAtPos(range.from).node;
  const el = dom instanceof HTMLElement ? dom : dom.parentElement;
  el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

export function replaceMatches(
  editor: Editor,
  ranges: readonly FindRange[],
  replacement: string,
): number {
  if (ranges.length === 0) return 0;
  const { state, dispatch } = editor.view;
  const tr = state.tr;
  for (const range of [...ranges].sort((a, b) => b.from - a.from)) {
    if (replacement) tr.insertText(replacement, range.from, range.to);
    else tr.delete(range.from, range.to);
  }
  dispatch(tr);
  return ranges.length;
}
