import type { RichNode } from '@omnory/domain';

export function tableSpan(value: unknown): number {
  const span = Number(value);
  return Number.isFinite(span) ? Math.max(1, Math.min(100, Math.trunc(span))) : 1;
}

export function boundedTableDoc(node: RichNode): RichNode {
  const cell = node.type === 'tableCell' || node.type === 'tableHeader';
  return {
    ...node,
    ...(cell
      ? {
          attrs: {
            ...node.attrs,
            colspan: tableSpan(node.attrs?.['colspan']),
            rowspan: tableSpan(node.attrs?.['rowspan']),
            colwidth: null,
          },
        }
      : {}),
    ...(node.content ? { content: node.content.map(boundedTableDoc) } : {}),
  };
}
