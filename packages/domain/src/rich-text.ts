export interface RichMark {
  type: string;
  attrs?: Record<string, unknown>;
}

export interface RichNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: RichNode[];
  text?: string;
  marks?: RichMark[];
}

const BLOCK_NODES = new Set([
  'paragraph',
  'heading',
  'blockquote',
  'codeBlock',
  'listItem',
  'taskItem',
  'horizontalRule',
  'tableRow',
]);

export function emptyDoc(): RichNode {
  return { type: 'doc', content: [{ type: 'paragraph' }] };
}

export function docFromPlainText(text: string): RichNode {
  const paragraphs = text.replace(/\r\n?/g, '\n').split('\n');
  return {
    type: 'doc',
    content: paragraphs.map((line) =>
      line.length > 0
        ? { type: 'paragraph', content: [{ type: 'text', text: line }] }
        : { type: 'paragraph' },
    ),
  };
}

export function richToPlainText(node: RichNode): string {
  const lines: string[] = [];
  let current = '';
  const flush = () => {
    lines.push(current);
    current = '';
  };
  const walk = (n: RichNode, depth: number) => {
    if (n.type === 'table') {
      if (current.length > 0) flush();
      for (const row of n.content ?? []) {
        lines.push(
          (row.content ?? []).map((cell) => richToPlainText(cell).replace(/\n/g, ' ')).join('\t'),
        );
      }
      return;
    }
    if (n.type === 'text') {
      current += n.text ?? '';
      return;
    }
    if (n.type === 'wikiLink') {
      current += String(n.attrs?.['label'] ?? '');
      return;
    }
    if (n.type === 'hardBreak') {
      flush();
      return;
    }
    if (n.type === 'taskItem') {
      current += n.attrs?.['checked'] ? '[x] ' : '[ ] ';
    }
    if (n.type === 'tableCell' || n.type === 'tableHeader') {
      if (current.length > 0) current += '\t';
    }
    const isBlock = BLOCK_NODES.has(n.type);
    const children = n.content ?? [];
    const hasBlockChildren = children.some((c) => BLOCK_NODES.has(c.type));
    for (const child of children) walk(child, depth + 1);
    if (isBlock && !hasBlockChildren) flush();
  };
  walk(node, 0);
  if (current.length > 0) flush();
  return lines.join('\n').replace(/\n+$/, '');
}

export function richTitle(node: RichNode): string {
  const text = richToPlainText(node);
  const first = text.split('\n').find((line) => line.trim().length > 0) ?? '';
  return first.trim().slice(0, 120);
}

export function isRichEmpty(node: RichNode): boolean {
  return (
    richToPlainText(node).trim().length === 0 &&
    !containsType(node, 'horizontalRule') &&
    !containsType(node, 'table')
  );
}

function containsType(node: RichNode, type: string): boolean {
  if (node.type === type) return true;
  return (node.content ?? []).some((child) => containsType(child, type));
}

export function wikiLinkTargets(node: RichNode, out: Set<string> = new Set()): Set<string> {
  if (node.type === 'wikiLink') {
    const id = node.attrs?.['id'];
    if (typeof id === 'string' && id.length <= 64) out.add(id);
  }
  for (const child of node.content ?? []) wikiLinkTargets(child, out);
  return out;
}
