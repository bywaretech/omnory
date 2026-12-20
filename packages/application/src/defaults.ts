import { type BlockContent, richToPlainText } from '@omnory/domain';
import type { Size } from '@omnory/workspace';

const CHAR_WIDTH = 7.4;

function wrappedLines(text: string, width: number, charWidth = CHAR_WIDTH): number {
  const perLine = Math.max(8, Math.floor(width / charWidth));
  return text
    .split('\n')
    .reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / perLine)), 0);
}

function textHeight(content: Extract<BlockContent, { kind: 'text' }>, width: number): number {
  let height = 30;
  for (const node of content.doc.content ?? []) {
    const text = richToPlainText({ type: 'doc', content: [node] });
    if (node.type === 'heading') height += 34 * wrappedLines(text, width - 36, 11);
    else
      height += 22.4 * wrappedLines(text, width - 36 - (node.type.endsWith('List') ? 22 : 0)) + 6;
  }
  return Math.max(56, Math.round(height));
}

export function defaultSize(content: BlockContent): Size & { autoHeight: boolean } {
  switch (content.kind) {
    case 'text':
      if (content.presentation === 'writer') return { w: 340, h: 260, autoHeight: false };
      return { w: 320, h: textHeight(content, 320), autoHeight: true };
    case 'code':
      if (content.miniApp) return { w: 340, h: 220, autoHeight: false };
      return {
        w: 520,
        h: Math.max(80, 52 + 20 * wrappedLines(content.source || ' ', 490, 7.6)),
        autoHeight: true,
      };
    case 'image': {
      const maxW = 420;
      const ratio = content.width > 0 && content.height > 0 ? content.height / content.width : 0.75;
      const w = Math.min(maxW, Math.max(120, content.width || maxW));
      return { w, h: Math.max(40, Math.round(w * ratio)), autoHeight: false };
    }
    case 'file':
      return { w: 300, h: 72, autoHeight: true };
    case 'link':
      return {
        w: 320,
        h: 88 + (content.note ? 22 * wrappedLines(content.note, 290) : 0),
        autoHeight: true,
      };
    case 'checklist':
      return {
        w: 300,
        h: 44 + (content.title ? 28 : 0) + 28 * Math.max(1, content.items.length),
        autoHeight: true,
      };
    case 'table': {
      const columns = content.rows[0]?.length ?? 2;
      return {
        w: Math.min(720, Math.max(280, columns * 140)),
        h: 2 + 34 * Math.max(1, content.rows.length),
        autoHeight: true,
      };
    }
    case 'ink':
      return { w: 200, h: 120, autoHeight: false };
    case 'frame':
      return { w: 720, h: 480, autoHeight: false };
    case 'unknown':
      return { w: 320, h: 96, autoHeight: true };
  }
}
