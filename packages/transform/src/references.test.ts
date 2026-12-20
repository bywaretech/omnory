import { expect, it } from 'vitest';
import { newBlockId } from '@omnory/domain';
import { makeBlock, textContent } from '@omnory/test-fixtures';
import { createBackup, readBackup } from './backup';
import { exportJson, exportTxt, exportMarkdown, exportCsv } from './exporters';
import { exportPdf } from './pdf';
import { exportDocx } from './docx';
import { exportZip } from './zip';
import type { ExportContext } from './export-types';
it('round-trips stable references and intentional dangling IDs in a portable backup', async () => {
  const target = makeBlock(textContent('Destino')),
    source = { ...makeBlock(textContent('Origem')), references: [target.id, newBlockId()] };
  const backup = await createBackup({
    blocks: [source, target],
    placements: [],
    connectors: [],
    revisions: [],
    assets: [],
    meta: {},
  });
  const read = await readBackup(backup);
  expect(read.data.blocks.find((b) => b.id === source.id)?.references).toEqual(source.references);
});
it('preserves references in product JSON and warns before data or document exports omit them', async () => {
  const source = { ...makeBlock(textContent('Origem')), references: [newBlockId()] };
  const context: ExportContext = {
    items: [{ block: source, placement: null, asset: null }],
    connectors: [],
    separator: '\n\n',
  };
  const product = exportJson(context, 'product');
  expect(JSON.parse(new TextDecoder().decode(product.data)).blocks[0].references).toEqual(
    source.references,
  );
  expect(product.warnings).toEqual([]);
  const exports = [
    exportJson(context, 'payload'),
    exportTxt(context),
    exportMarkdown(context),
    exportCsv(context, ',', true),
    await exportPdf(context, 'Documento'),
    await exportDocx(context, 'Documento'),
    await exportZip(context),
  ];
  for (const result of exports)
    expect(result.warnings).toContainEqual({ code: 'referencesOmitted' });
  const partial = exportTxt({
    ...context,
    items: [{ ...context.items[0]!, selectionText: 'seleção exata' }],
  });
  expect(new TextDecoder().decode(partial.data)).toBe('seleção exata');
  expect(partial.warnings).toEqual([]);
});
