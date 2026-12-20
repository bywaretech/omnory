import type { RichMark, RichNode } from '@omnory/domain';

const INLINE =
  /(`[^`\n]+`)|(\*\*[^*\n]+\*\*|__[^_\n]+__)|(\*[^*\n]+\*|_[^_\n]+_)|(~~[^~\n]+~~)|(\[[^\]\n]+\]\((?:https?:\/\/|mailto:)[^)\s]+\))/g;

function inline(text: string, marks: RichMark[] = []): RichNode[] {
  const out: RichNode[] = [];
  let cursor = 0;
  for (const match of text.matchAll(INLINE)) {
    const at = match.index ?? 0;
    if (at > cursor)
      out.push({ type: 'text', text: text.slice(cursor, at), ...(marks.length ? { marks } : {}) });
    const token = match[0];
    if (match[1])
      out.push({ type: 'text', text: token.slice(1, -1), marks: [...marks, { type: 'code' }] });
    else if (match[2]) out.push(...inline(token.slice(2, -2), [...marks, { type: 'bold' }]));
    else if (match[3]) out.push(...inline(token.slice(1, -1), [...marks, { type: 'italic' }]));
    else if (match[4]) out.push(...inline(token.slice(2, -2), [...marks, { type: 'strike' }]));
    else if (match[5]) {
      const label = token.slice(1, token.indexOf(']('));
      const href = token.slice(token.indexOf('](') + 2, -1);
      out.push(...inline(label, [...marks, { type: 'link', attrs: { href } }]));
    }
    cursor = at + token.length;
  }
  if (cursor < text.length)
    out.push({ type: 'text', text: text.slice(cursor), ...(marks.length ? { marks } : {}) });
  return out.filter((n) => n.text !== '');
}

const paragraph = (text: string): RichNode => {
  const content = inline(text);
  return content.length ? { type: 'paragraph', content } : { type: 'paragraph' };
};

export function looksLikeMarkdown(text: string): boolean {
  const lines = text.split('\n');
  const hits = lines.filter((l) =>
    /^(#{1,6} |\s*[-*+] (\[[ xX]\] )?|\s*\d+\. |> |```)/.test(l),
  ).length;
  return hits >= 2 || /^#{1,3} \S/m.test(text) || /\*\*[^*]+\*\*|\[[^\]]+\]\(https?:/.test(text);
}

export function markdownToRich(markdown: string): RichNode {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const content: RichNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const fence = /^(```|~~~)\s*([\w+-]*)\s*$/.exec(line);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i]!.startsWith(fence[1]!)) body.push(lines[i++]!);
      i++;
      content.push({
        type: 'codeBlock',
        attrs: { language: fence[2] || null },
        content: body.length ? [{ type: 'text', text: body.join('\n') }] : [],
      });
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      content.push({
        type: 'heading',
        attrs: { level: Math.min(3, heading[1]!.length) },
        content: inline(heading[2]!),
      });
      i++;
      continue;
    }
    if (/^(\s*[-*_]){3,}\s*$/.test(line)) {
      content.push({ type: 'horizontalRule' });
      i++;
      continue;
    }
    if (line.startsWith('>')) {
      const quoted: string[] = [];
      while (i < lines.length && lines[i]!.startsWith('>'))
        quoted.push(lines[i++]!.replace(/^>\s?/, ''));
      content.push({
        type: 'blockquote',
        content: markdownToRich(quoted.join('\n')).content ?? [],
      });
      continue;
    }
    const list = /^\s*([-*+]|\d+\.)\s+/.exec(line);
    if (list) {
      const ordered = /\d/.test(list[1]!);
      const task = /^\s*[-*+]\s+\[[ xX]\]\s/.test(line);
      const items: RichNode[] = [];
      while (i < lines.length) {
        const current = lines[i]!;
        const match = ordered
          ? /^\s*\d+\.\s+(.*)$/.exec(current)
          : /^\s*[-*+]\s+(.*)$/.exec(current);
        if (!match) break;
        const text = match[1]!;
        if (task) {
          const checked = /^\[[xX]\]/.test(text);
          items.push({
            type: 'taskItem',
            attrs: { checked },
            content: [paragraph(text.replace(/^\[[ xX]\]\s*/, ''))],
          });
        } else items.push({ type: 'listItem', content: [paragraph(text)] });
        i++;
      }
      const start = ordered ? Number(/^\s*(\d+)/.exec(line)?.[1] ?? 1) : undefined;
      content.push({
        type: task ? 'taskList' : ordered ? 'orderedList' : 'bulletList',
        ...(ordered ? { attrs: { start } } : {}),
        content: items,
      });
      continue;
    }
    if (line.trim() === '') {
      i++;
      continue;
    }
    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i]!.trim() !== '' &&
      !/^(#{1,6}\s|```|~~~|>|\s*([-*+]|\d+\.)\s)/.test(lines[i]!)
    )
      para.push(lines[i++]!);
    const nodes: RichNode[] = [];
    para.forEach((text, index) => {
      if (index > 0) nodes.push({ type: 'hardBreak' });
      nodes.push(...inline(text));
    });
    content.push(nodes.length ? { type: 'paragraph', content: nodes } : { type: 'paragraph' });
  }
  return { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] };
}
