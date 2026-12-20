import type { BlockContent, RichNode } from '@omnory/domain';
import { getSchema } from '@tiptap/core';
import type { Schema } from '@tiptap/pm/model';
import {
  initProseMirrorDoc,
  updateYFragment,
  yXmlFragmentToProseMirrorRootNode,
} from '@tiptap/y-tiptap';
import type * as Y from 'yjs';
import { createExtensions } from './RichTextEditor';
import { CODE_FIELD, RICH_FIELD } from './binding';
import {
  checklistPrint,
  fitsChecklist,
  fitsTable,
  readChecklist,
  readTable,
  replaceText,
  tablePrint,
  writeChecklist,
  writeTable,
} from './collab-structured';
import { boundedTableDoc } from './table-attrs';

let cached: Schema | null = null;
const schema = () => (cached ??= getSchema(createExtensions('')));

function parse(doc: RichNode) {
  const source = doc.content?.length ? doc : { ...doc, content: [{ type: 'paragraph' }] };
  try {
    const node = schema().nodeFromJSON(boundedTableDoc(source));
    node.check();
    return node;
  } catch {
    return null;
  }
}

const lines = (source: string) => source.replace(/\r\n?/g, '\n');

export function createCollabCodec() {
  return {
    fingerprint(content: BlockContent): string | null {
      if (content.kind === 'code') return `code:${lines(content.source)}`;
      if (content.kind === 'checklist')
        return fitsChecklist(content) ? `checklist:${checklistPrint(content)}` : null;
      if (content.kind === 'table')
        return fitsTable(content) ? `table:${tablePrint(content)}` : null;
      if (content.kind !== 'text') return null;
      const node = parse(content.doc);
      return node ? `text:${JSON.stringify(node.toJSON())}` : null;
    },
    write(doc: Y.Doc, content: BlockContent, origin: unknown): void {
      if (content.kind === 'code') {
        doc.transact(() => replaceText(doc.getText(CODE_FIELD), lines(content.source)), origin);
        return;
      }
      if (content.kind === 'checklist')
        return doc.transact(() => writeChecklist(doc, content), origin);
      if (content.kind === 'table') return doc.transact(() => writeTable(doc, content), origin);
      if (content.kind !== 'text') return;
      const node = parse(content.doc);
      if (!node) return;
      const fragment = doc.getXmlFragment(RICH_FIELD);
      doc.transact(() => {
        const { meta } = initProseMirrorDoc(fragment, schema());
        updateYFragment(doc, fragment, node, meta);
      }, origin);
    },
    read(doc: Y.Doc, content: BlockContent): BlockContent {
      if (content.kind === 'code')
        return { ...content, source: doc.getText(CODE_FIELD).toString() };
      if (content.kind === 'checklist') return readChecklist(doc, content);
      if (content.kind === 'table') return readTable(doc, content);
      if (content.kind !== 'text') return content;
      const node = yXmlFragmentToProseMirrorRootNode(doc.getXmlFragment(RICH_FIELD), schema());
      return { ...content, doc: node.toJSON() as RichNode };
    },
  };
}
