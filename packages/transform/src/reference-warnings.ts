import type { ExportContext, ExportWarning } from './export-types';
export function referenceWarnings(context: ExportContext): ExportWarning[] {
  return context.items.some(
    (item) => item.selectionText === undefined && item.block.references?.length,
  )
    ? [{ code: 'referencesOmitted' }]
    : [];
}
