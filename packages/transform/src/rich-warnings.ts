import type { RichNode } from '@omnory/domain';
import type { ExportContext, ExportWarning } from './export-types';

function hasSpanningCells(node: RichNode): boolean {
  if (
    (node.type === 'tableCell' || node.type === 'tableHeader') &&
    (Number(node.attrs?.['colspan'] ?? 1) > 1 || Number(node.attrs?.['rowspan'] ?? 1) > 1)
  )
    return true;
  return (node.content ?? []).some(hasSpanningCells);
}

export function richTableWarnings(context: ExportContext): ExportWarning[] {
  return context.items.some(
    (item) =>
      item.selectionText === undefined &&
      item.block.content.kind === 'text' &&
      hasSpanningCells(item.block.content.doc),
  )
    ? [{ code: 'tableStructureSimplified' }]
    : [];
}
