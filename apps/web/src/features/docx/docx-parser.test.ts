// @vitest-environment jsdom
import { exportDocx } from '@omnory/transform';
import { describe, expect, it } from 'vitest';
import { isDocxFile } from './docx-mime';
import { docxToRichDoc, extractDocxPlainText, parseDocxBytes } from './docx-parser';

describe('DOCX local parser', () => {
  it('detects DOCX by mime or extension', () => {
    expect(
      isDocxFile(
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'arquivo',
      ),
    ).toBe(true);
    expect(isDocxFile('application/zip', 'Relatorio.DOCX')).toBe(true);
    expect(isDocxFile('application/pdf', 'arquivo.pdf')).toBe(false);
  });

  it('roundtrips headings, formatted text and tables exported as DOCX', async () => {
    const exported = await exportDocx(
      {
        connectors: [],
        separator: '\n\n',
        items: [
          {
            placement: null,
            asset: null,
            block: {
              id: 'b1' as never,
              content: {
                kind: 'text',
                doc: {
                  type: 'doc',
                  content: [
                    {
                      type: 'heading',
                      attrs: { level: 1 },
                      content: [{ type: 'text', text: 'Plano Trimestral' }],
                    },
                    {
                      type: 'paragraph',
                      content: [
                        { type: 'text', text: 'Resumo com ' },
                        { type: 'text', text: 'destaque', marks: [{ type: 'bold' }] },
                        { type: 'text', text: ' importante.' },
                      ],
                    },
                  ],
                },
              },
              createdAt: 1,
              updatedAt: 1,
              deletedAt: null,
              locked: false,
              color: null,
            },
          },
          {
            placement: null,
            asset: null,
            block: {
              id: 'b2' as never,
              content: {
                kind: 'table',
                header: true,
                rows: [
                  ['Meta', 'Status'],
                  ['Entrega', 'Concluída'],
                ],
              },
              createdAt: 2,
              updatedAt: 2,
              deletedAt: null,
              locked: false,
              color: null,
            },
          },
        ],
      },
      'Teste',
    );

    const parsed = parseDocxBytes(exported.data, { includeImages: false });
    expect(parsed.blocks.some((b) => b.kind === 'heading' && b.text === 'Plano Trimestral')).toBe(
      true,
    );
    expect(
      parsed.blocks.some(
        (b) => b.kind === 'paragraph' && b.runs.some((r) => r.bold && r.text === 'destaque'),
      ),
    ).toBe(true);
    expect(parsed.blocks.some((b) => b.kind === 'table' && b.rows.length === 2)).toBe(true);
    expect(extractDocxPlainText(exported.data)).toContain('Plano Trimestral');
    expect(parsed.wordCount).toBeGreaterThan(5);

    const rich = docxToRichDoc(parsed);
    expect(rich.type).toBe('doc');
    expect(rich.content?.length).toBeGreaterThanOrEqual(2);
  });
});
