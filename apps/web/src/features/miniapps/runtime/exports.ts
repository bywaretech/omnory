import { tr } from '../../../app/tr';
import type { MiniAppDocument, MiniAppMetadata } from '@omnory/domain';
import { evaluateSheet } from '@omnory/domain';
import { sanitizeFileName, uniqueName, stringifyDelimited } from '@omnory/transform';
import { zipSync, strToU8, type Zippable } from 'fflate';
export function exportTrackerCsv(app: MiniAppMetadata, doc: MiniAppDocument) {
  const title = sanitizeFileName(app.title);
  const header = doc.fields.map((f) => f.label);
  const rows = doc.rows.map((row) =>
    doc.fields.map((f) => {
      const value = row[f.key];
      if (f.type === 'checkbox') return value ? tr('tools.yes') : tr('tools.no');
      return value === undefined ? '' : String(value);
    }),
  );
  return {
    suggestedName: `${title}.csv`,
    mime: 'text/csv;charset=utf-8',
    data: new TextEncoder().encode(stringifyDelimited([header, ...rows], ',')),
  };
}

export function exportMiniApp(app: MiniAppMetadata, doc: MiniAppDocument) {
  const title = sanitizeFileName(app.title);
  if (app.id === 'code-studio') {
    const used = new Set<string>(),
      files: Zippable = {};
    for (const file of doc.files)
      files[uniqueName(sanitizeFileName(file.name), used)] = strToU8(file.source);
    return { suggestedName: `${title}.zip`, mime: 'application/zip', data: zipSync(files) };
  }
  if (app.id === 'sheets') {
    const rows = evaluateSheet(doc.cells).map((row) =>
      row.map((value) => (value instanceof Error ? tr('tools.cellError') : value)),
    );
    return {
      suggestedName: `${title}.csv`,
      mime: 'text/csv;charset=utf-8',
      data: new TextEncoder().encode(stringifyDelimited(rows, ',')),
    };
  }
  return {
    suggestedName: `${title}.miniapp.json`,
    mime: 'application/json',
    data: new TextEncoder().encode(
      JSON.stringify({ format: 'omnory.miniapp', version: 1, app, document: doc }, null, 2),
    ),
  };
}
