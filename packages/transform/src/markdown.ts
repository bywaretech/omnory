import { orderedTableRows } from '@omnory/domain';
import {
  type BlockContent,
  contentToPlainText,
  hostOf,
  type RichMark,
  type RichNode,
} from '@omnory/domain';

function escapeInline(text: string): string {
  return text.replace(/([\\`*_[\]#<>|])/g, '\\$1');
}

function wrapMarks(text: string, marks: readonly RichMark[] = []): string {
  let out = marks.some((m) => m.type === 'code')
    ? `\`${text.replace(/`/g, '​`')}\``
    : escapeInline(text);
  for (const mark of marks) {
    if (mark.type === 'bold') out = `**${out}**`;
    if (mark.type === 'italic') out = `*${out}*`;
    if (mark.type === 'strike') out = `~~${out}~~`;
    if (mark.type === 'link') {
      const href = String(mark.attrs?.['href'] ?? '');
      if (/^(https?:|mailto:)/i.test(href)) out = `[${out}](${href.replace(/\)/g, '%29')})`;
    }
  }
  return out;
}

function inline(nodes: readonly RichNode[] = []): string {
  return nodes
    .map((node) => {
      if (node.type === 'text') return wrapMarks(node.text ?? '', node.marks);
      if (node.type === 'hardBreak') return '  \n';
      if (node.type === 'wikiLink')
        return `[[${String(node.attrs?.['label'] ?? '').replace(/[[\]]/g, '')}]]`;
      return inline(node.content);
    })
    .join('');
}

function blocks(nodes: readonly RichNode[] = [], indent = ''): string[] {
  const out: string[] = [];
  for (const node of nodes) {
    switch (node.type) {
      case 'heading': {
        const level = Math.min(6, Math.max(1, Number(node.attrs?.['level'] ?? 1)));
        out.push(`${indent}${'#'.repeat(level)} ${inline(node.content)}`);
        break;
      }
      case 'paragraph':
        out.push(indent + inline(node.content));
        break;
      case 'blockquote':
        out.push(
          blocks(node.content)
            .map((line) => `${indent}> ${line}`)
            .join('\n'),
        );
        break;
      case 'codeBlock': {
        const language = String(node.attrs?.['language'] ?? '');
        const code = (node.content ?? []).map((c) => c.text ?? '').join('');
        const fence = code.includes('```') ? '~~~~' : '```';
        out.push(`${indent}${fence}${language}\n${code}\n${indent}${fence}`);
        break;
      }
      case 'horizontalRule':
        out.push(`${indent}---`);
        break;
      case 'bulletList':
      case 'orderedList':
      case 'taskList': {
        const start = Number(node.attrs?.['start'] ?? 1);
        const items = (node.content ?? []).map((item, i) => {
          const marker =
            node.type === 'orderedList'
              ? `${start + i}.`
              : node.type === 'taskList'
                ? `- [${item.attrs?.['checked'] ? 'x' : ' '}]`
                : '-';
          const [first = '', ...rest] = blocks(item.content, '').join('\n').split('\n');
          const pad = ' '.repeat(marker.length + 1);
          return [
            `${indent}${marker} ${first}`,
            ...rest.map((line) => (line ? `${indent}${pad}${line}` : '')),
          ].join('\n');
        });
        out.push(items.join('\n'));
        break;
      }
      case 'table': {
        const rows = (node.content ?? []).map((row) =>
          (row.content ?? []).map((cell) => blocks(cell.content).join(' ').replace(/\n/g, ' ')),
        );
        out.push(
          tableMarkdown(
            rows,
            (node.content?.[0]?.content ?? []).some((cell) => cell.type === 'tableHeader'),
            true,
          ),
        );
        break;
      }
      default:
        if (node.content) out.push(...blocks(node.content, indent));
        else if (node.text) out.push(indent + escapeInline(node.text));
    }
  }
  return out;
}

export function richToMarkdown(doc: RichNode): string {
  return blocks(doc.content)
    .join('\n\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function tableMarkdown(
  rows: readonly (readonly string[])[],
  header: boolean,
  formatted = false,
): string {
  if (rows.length === 0) return '';
  const width = Math.max(...rows.map((r) => r.length));
  const cell = (value: string | undefined) => {
    const text = (value ?? '').replace(/\r?\n/g, ' ');
    return formatted
      ? text.replace(/(\\*)\|/g, (match, slashes: string) =>
          slashes.length % 2 ? match : `${slashes}\\|`,
        )
      : text.replace(/\\/g, '\\\\').replace(/\|/g, '\\|');
  };
  const line = (row: readonly string[]) =>
    `| ${Array.from({ length: width }, (_, i) => cell(row[i])).join(' | ')} |`;
  const head = header ? rows[0]! : Array.from({ length: width }, () => '');
  const body = header ? rows.slice(1) : rows;
  return [
    line(head),
    `| ${Array.from({ length: width }, () => '---').join(' | ')} |`,
    ...body.map(line),
  ].join('\n');
}

export function contentToMarkdown(content: BlockContent, assetPath?: string): string {
  switch (content.kind) {
    case 'text':
      return richToMarkdown(content.doc);
    case 'code': {
      const fence = content.source.includes('```') ? '~~~~' : '```';
      return `${fence}${content.language === 'plaintext' ? '' : content.language}\n${content.source}\n${fence}`;
    }
    case 'image':
      return assetPath
        ? `![${escapeInline(content.alt)}](${encodeURI(assetPath)})`
        : `*[${escapeInline(content.alt || content.name)}]*`;
    case 'file':
      return assetPath
        ? `[${escapeInline(content.name)}](${encodeURI(assetPath)})`
        : `*${escapeInline(content.name)}*`;
    case 'link': {
      const label = escapeInline(content.title || hostOf(content.url));
      const safe = /^(https?:|mailto:)/i.test(content.url) ? content.url.replace(/\)/g, '%29') : '';
      const head = safe ? `[${label}](${safe})` : label;
      return content.note ? `${head}\n\n${content.note}` : head;
    }
    case 'checklist':
      return [
        content.title ? `**${escapeInline(content.title)}**` : '',
        ...content.items.map((item) => `- [${item.done ? 'x' : ' '}] ${escapeInline(item.text)}`),
      ]
        .filter(Boolean)
        .join('\n');
    case 'table':
      return tableMarkdown(
        orderedTableRows(content).map((r) => r.cells),
        content.header,
      );
    case 'ink':
      return '';
    case 'frame':
      return content.title ? `## ${escapeInline(content.title)}` : '';
    case 'unknown':
      return `\`\`\`json\n${content.raw}\n\`\`\``;
  }
}

export function contentToText(content: BlockContent): string {
  return contentToPlainText(content);
}
