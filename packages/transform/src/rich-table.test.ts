import { type RichNode } from '@omnory/domain';
import { makeBlock, makePlacement } from '@omnory/test-fixtures';
import { PDFDocument } from 'pdf-lib';
import { unzipSync, strFromU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { exportDocx } from './docx';
import { exportMarkdown, exportTxt } from './exporters';
import { exportPdf } from './pdf';
import type { ExportContext } from './export-types';

function context(merged = false, count = 1): ExportContext {
  const cell = (type: string, text: string): RichNode => ({
    type,
    attrs: { colspan: merged ? 2 : 1 },
    content: [{ type: 'paragraph', content: [{ type: 'text', text, marks: [{ type: 'bold' }] }] }],
  });
  const doc: RichNode = {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Antes da tabela' }] },
      {
        type: 'table',
        content: [
          {
            type: 'tableRow',
            content: [cell('tableHeader', 'Nome'), cell('tableHeader', 'Valor')],
          },
          ...Array.from({ length: count }, (_, i) => ({
            type: 'tableRow',
            content: [cell('tableCell', `Ana ${i + 1} | revisão`), cell('tableCell', '42')],
          })),
        ],
      },
      { type: 'paragraph', content: [{ type: 'text', text: 'Depois da tabela' }] },
    ],
  };
  const block = makeBlock({ kind: 'text', doc });
  return {
    items: [{ block, placement: makePlacement(block, 0, 0), asset: null }],
    connectors: [],
    separator: '\n\n',
  };
}

describe('rich table export', () => {
  it('preserves row/column boundaries in TXT and escapes Markdown table pipes once', () => {
    const ctx = context();
    expect(new TextDecoder().decode(exportTxt(ctx).data)).toBe(
      'Antes da tabela\nNome\tValor\nAna 1 | revisão\t42\nDepois da tabela',
    );
    const md = new TextDecoder().decode(exportMarkdown(ctx).data);
    expect(md).toContain('| **Ana 1 \\| revisão** | **42** |');
    expect(md).toContain('| --- | --- |');
    expect(md.indexOf('Antes')).toBeLessThan(md.indexOf('Nome'));
    expect(md.indexOf('Depois')).toBeGreaterThan(md.indexOf('42'));
  });

  it('exports a native DOCX table with rich cell marks between adjacent paragraphs', async () => {
    const result = await exportDocx(context(), 'Tabela');
    const files = unzipSync(result.data);
    const xml = strFromU8(files['word/document.xml']!);
    expect(xml).toContain('<w:tbl>');
    expect(xml.match(/<w:tc>/g)).toHaveLength(4);
    expect(xml).toContain('<w:b/>');
    expect(xml.indexOf('Antes')).toBeLessThan(xml.indexOf('<w:tbl>'));
    expect(xml.indexOf('Depois')).toBeGreaterThan(xml.indexOf('</w:tbl>'));
    expect(result.warnings).toEqual([]);
  });

  it('paginates table rows in a selectable PDF and warns when merged cells are flattened', async () => {
    const result = await exportPdf(context(false, 100), 'Tabela');
    const pdf = await PDFDocument.load(result.data);
    expect(pdf.getPageCount()).toBeGreaterThan(1);
    expect(result.warnings).toEqual([]);
    for (const output of [
      exportMarkdown(context(true)),
      await exportDocx(context(true), 'Tabela'),
      await exportPdf(context(true), 'Tabela'),
    ])
      expect(output.warnings).toContainEqual({ code: 'tableStructureSimplified' });
  });
});

it('keeps visible table order in semantic exports while product JSON retains the source rows', async () => {
  const { exportCsv, exportJson } = await import('./exporters');
  const rows = [
    ['Nome', 'Valor'],
    ['Bia', '10,50'],
    ['Ana', '2,00'],
  ];
  const block = makeBlock({
    kind: 'table',
    header: true,
    rows,
    sort: { column: 1, mode: 'number', direction: 'asc', locale: 'pt-BR' },
  });
  const ctx: ExportContext = {
    items: [{ block, placement: makePlacement(block, 0, 0), asset: null }],
    connectors: [],
    separator: '\n\n',
  };
  expect(new TextDecoder().decode(exportCsv(ctx, '\t', false).data).split('\r\n')[1]).toBe(
    'Ana\t2,00',
  );
  expect(new TextDecoder().decode(exportTxt(ctx).data)).toContain('Ana\t2,00\nBia\t10,50');
  const product = JSON.parse(new TextDecoder().decode(exportJson(ctx, 'product').data));
  expect(product.blocks[0].content.rows).toEqual(rows);
  expect(product.blocks[0].content.sort.direction).toBe('asc');
});

it('renders table cells as separate columns and borders in the visual scene', async () => {
  const { buildScene } = await import('./scene');
  const source = context();
  source.items[0]!.placement!.h = 300;
  const scene = buildScene(
    source.items,
    [],
    {
      background: '#fff',
      surface: '#fff',
      border: '#ccc',
      text: '#111',
      muted: '#666',
      accent: '#4459c7',
      codeBackground: '#eee',
    },
    (text, size) => text.length * size * 0.5,
  );
  const cells = scene.primitives.filter((p) => p.type === 'rect' && p.r === 0);
  expect(cells).toHaveLength(4);
  expect(new Set(cells.map((p) => (p.type === 'rect' ? p.x : 0))).size).toBe(2);
  expect(scene.primitives.some((p) => p.type === 'text' && p.text.includes('42'))).toBe(true);
});
