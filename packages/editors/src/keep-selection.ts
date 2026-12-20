import { Extension } from '@tiptap/core';
import { yCursorPluginKey } from '@tiptap/y-tiptap';
import type { CollabBinding } from './binding';

export const keepSelection = (collab: CollabBinding) =>
  Extension.create({
    name: 'keepSelection',
    dispatchTransaction({ transaction, next }) {
      const cursors: unknown = transaction.getMeta(yCursorPluginKey);
      if (!cursors || transaction.docChanged) return next(transaction);
      collab.flush?.();
      next(this.editor.state.tr.setMeta(yCursorPluginKey, cursors));
    },
  });
