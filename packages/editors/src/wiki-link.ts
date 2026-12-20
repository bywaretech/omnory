import { mergeAttributes, Node } from '@tiptap/core';

export interface WikiCandidate {
  id: string;
  label: string;
  kind: string;
}

export interface WikiSource {
  search: (query: string) => WikiCandidate[];
  create?: (title: string) => string | null;
  open?: (id: string) => void;
  labels: { create: (title: string) => string; empty: string; heading: string };
}

export const WIKI_TRIGGER = /\[\[([^[\]\n]{0,80})$/;
const SAFE_ID = /^[0-9a-f-]{36}$/;

export const WikiLink = Node.create({
  name: 'wikiLink',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      id: {
        default: null,
        parseHTML: (el) => {
          const id = el.getAttribute('data-wiki-id');
          return id && SAFE_ID.test(id) ? id : null;
        },
        renderHTML: (attrs) => (attrs['id'] ? { 'data-wiki-id': String(attrs['id']) } : {}),
      },
      label: {
        default: '',
        parseHTML: (el) => (el.textContent ?? '').slice(0, 200),
        renderHTML: () => ({}),
      },
    };
  },
  parseHTML() {
    return [{ tag: 'span[data-wiki-id]' }];
  },
  renderHTML({ node, HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(HTMLAttributes, { class: 'wiki-link', contenteditable: 'false' }),
      String(node.attrs['label'] ?? ''),
    ];
  },
  renderText({ node }) {
    return `[[${String(node.attrs['label'] ?? '')}]]`;
  },
});
