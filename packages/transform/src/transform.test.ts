import { type AssetId, SCHEMA_VERSION } from '@omnory/domain';
import { codeContent, makeBlock, makePlacement, textContent } from '@omnory/test-fixtures';
import { sha256Hex } from '@omnory/crypto';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { createBackup, readBackup } from './backup';
import { detectDelimited, guardFormula, parseDelimited, stringifyDelimited } from './csv';
import type { ExportContext, ExportItem } from './export-types';
import { exportCsv, exportMarkdown, exportTxt } from './exporters';
import { richToMarkdown } from './markdown';
import { isSafeArchivePath, sanitizeFileName } from './names';
import { orderItems } from './order';
import { exportPdf } from './pdf';
import { changeCase, dedupeLines, diffLines, sortLines } from './text-ops';

const FAST = { memoryKiB: 8192, iterations: 1, parallelism: 1 };
const item = (
  block: ReturnType<typeof makeBlock>,
  x = 0,
  y = 0,
  extra: Partial<ExportItem> = {},
): ExportItem => ({
  block,
  placement: makePlacement(block, x, y),
  asset: null,
  ...extra,
});
const ctx = (items: ExportItem[]): ExportContext => ({ items, connectors: [], separator: '\n\n' });

describe('csv', () => {
  it('parses quoted fields and detects TSV', () => {
    expect(parseDelimited('a,"b, c"\n"x""y",z', ',')).toEqual([
      ['a', 'b, c'],
      ['x"y', 'z'],
    ]);
    expect(detectDelimited('nome\tidade\nAna\t30\nBia\t25')?.delimiter).toBe('\t');
    expect(detectDelimited('apenas uma linha de texto')).toBeNull();
  });

  it('guards against formula injection', () => {
    expect(guardFormula('=HYPERLINK("x")')).toBe(`'=HYPERLINK("x")`);
    expect(stringifyDelimited([['@SUM(A1)', 'ok']], ',')).toBe(`'@SUM(A1),ok`);
    expect(stringifyDelimited([['=1+1']], ',', { guardFormulas: false })).toBe('=1+1');
  });
});

describe('text operations', () => {
  it('handles case, sorting, dedupe and diff', () => {
    expect(changeCase('olá MUNDO', 'title')).toBe('Olá Mundo');
    expect(sortLines('b\nÁ\na', { locale: 'pt-BR' })).toBe('Á\na\nb');
    expect(dedupeLines('a\nb\na\n\n\nb')).toBe('a\nb\n\n');
    expect(diffLines('a\nb\nc', 'a\nc\nd').map((l) => l.type)).toEqual([
      'same',
      'removed',
      'same',
      'added',
    ]);
  });
});

describe('exports', () => {
  it('exports exactly a partial selection as UTF-8 text without a title', () => {
    const block = makeBlock(textContent('Primeira linha\nSegunda linha com acentuação'));
    const result = exportTxt(ctx([item(block, 0, 0, { selectionText: 'linha com acentuação' })]));
    expect(new TextDecoder().decode(result.data)).toBe('linha com acentuação');
  });

  it('orders items visually', () => {
    const a = item(makeBlock(textContent('A')), 0, 0);
    const b = item(makeBlock(textContent('B')), 500, 10);
    const c = item(makeBlock(textContent('C')), 0, 400);
    expect(orderItems([c, b, a], 'visual').map((i) => i.block.content)).toEqual(
      [a, b, c].map((i) => i.block.content),
    );
  });

  it('converts rich text to markdown', () => {
    const md = richToMarkdown({
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Plano' }] },
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [
                {
                  type: 'paragraph',
                  content: [{ type: 'text', text: 'item', marks: [{ type: 'bold' }] }],
                },
              ],
            },
          ],
        },
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'site',
              marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
            },
          ],
        },
      ],
    });
    expect(md).toBe('## Plano\n\n- **item**\n\nsite');
  });

  it('exports markdown with fenced code', () => {
    const result = exportMarkdown(ctx([item(makeBlock(codeContent('const a = 1;')))]));
    expect(new TextDecoder().decode(result.data)).toContain('```typescript\nconst a = 1;\n```');
  });

  it('builds a paginated PDF respecting order and flags lossy characters', async () => {
    const long = Array.from({ length: 200 }, (_, i) => `Linha ${i} com acentuação`).join('\n');
    const result = await exportPdf(
      ctx([
        item(makeBlock(textContent(long))),
        item(makeBlock(codeContent('fn main() { println!("olá 🚀"); }', 'rust'))),
      ]),
      'Teste',
    );
    const head = new TextDecoder().decode(result.data.slice(0, 8));
    expect(head.startsWith('%PDF-')).toBe(true);
    expect(result.warnings).toContainEqual({ code: 'unsupportedCharacters', count: 1 });
  });

  it('exports CSV only from tables', () => {
    const table = makeBlock({
      kind: 'table',
      header: true,
      rows: [
        ['a', 'b'],
        ['=cmd', '2'],
      ],
    });
    const result = exportCsv(ctx([item(table), item(makeBlock(textContent('x')))]), ',', true);
    expect(new TextDecoder().decode(result.data)).toBe("a,b\r\n'=cmd,2");
  });
});

describe('names', () => {
  it('sanitizes file names and archive paths', () => {
    expect(sanitizeFileName('../../etc/passwd')).toBe('etc passwd');
    expect(sanitizeFileName('CON')).toBe('item');
    expect(isSafeArchivePath('assets/../../x')).toBe(false);
    expect(isSafeArchivePath('/abs')).toBe(false);
    expect(isSafeArchivePath('data/blocks.json')).toBe(true);
  });
});

describe('backup', () => {
  const block = makeBlock(textContent('conteúdo do backup'));
  const assetId = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b' as AssetId;
  const data = {
    blocks: [block],
    placements: [makePlacement(block, 5, 6)],
    connectors: [],
    revisions: [],
    assets: [
      {
        meta: {
          id: assetId,
          sha256: '039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81',
          size: 3,
          mime: 'image/png',
          name: 'x.png',
          createdAt: 1,
        },
        data: new Uint8Array([1, 2, 3]),
      },
    ],
    meta: { camera: { x: 1, y: 2, zoom: 1 } },
  };

  it('round-trips preserving IDs and checksums', async () => {
    const bytes = await createBackup(data);
    const inspection = await readBackup(bytes);
    expect(inspection.manifest.schemaVersion).toBe(SCHEMA_VERSION);
    expect(inspection.data.blocks[0]!.id).toBe(block.id);
    expect(inspection.data.assets[0]!.data).toEqual(new Uint8Array([1, 2, 3]));
    expect(inspection.data.meta).toEqual(data.meta);
  });

  it('encrypts with a password', async () => {
    const bytes = await createBackup(data, { password: 'backup-secreto', kdf: FAST });
    expect(new TextDecoder('latin1').decode(bytes)).not.toContain('conteúdo');
    await expect(readBackup(bytes)).rejects.toMatchObject({ code: 'backup.passwordRequired' });
    await expect(readBackup(bytes, 'errada')).rejects.toMatchObject({
      code: 'vault.wrongPassword',
    });
    expect((await readBackup(bytes, 'backup-secreto')).data.blocks).toHaveLength(1);
  });

  it('rejects unlisted data, false counts, duplicate IDs and inconsistent asset hashes', async () => {
    const archive = await createBackup(data);
    const files = unzipSync(archive);
    const readManifest = () =>
      JSON.parse(new TextDecoder().decode(files['manifest.json'])) as {
        files: Record<string, { sha256: string; size: number }>;
        counts: { blocks: number };
      };
    const write = async (path: string, value: unknown) => {
      const changed = { ...files, [path]: strToU8(JSON.stringify(value)) };
      const manifest = readManifest();
      manifest.files[path] = {
        sha256: await sha256Hex(changed[path]!),
        size: changed[path]!.length,
      };
      changed['manifest.json'] = strToU8(JSON.stringify(manifest));
      return zipSync(changed);
    };
    const missing = readManifest();
    delete missing.files['data/blocks.json'];
    await expect(
      readBackup(zipSync({ ...files, 'manifest.json': strToU8(JSON.stringify(missing)) })),
    ).rejects.toMatchObject({ code: 'backup.checksum' });
    const counts = readManifest();
    counts.counts.blocks = 99;
    await expect(
      readBackup(zipSync({ ...files, 'manifest.json': strToU8(JSON.stringify(counts)) })),
    ).rejects.toMatchObject({ code: 'backup.invalid' });
    await expect(readBackup(await write('data/blocks.json', [block, block]))).rejects.toMatchObject(
      { code: 'backup.invalid' },
    );
    await expect(
      readBackup(
        await write('data/assets.json', [{ ...data.assets[0]!.meta, sha256: 'f'.repeat(64) }]),
      ),
    ).rejects.toMatchObject({ code: 'backup.checksum' });
    await expect(
      readBackup(await write('data/placements.json', [{ ...data.placements[0], id: assetId }])),
    ).rejects.toMatchObject({ code: 'backup.invalid' });
  });

  it('accepts only explicitly declared missing attachments', async () => {
    const image = makeBlock({
      kind: 'image',
      assetId,
      name: 'x.png',
      mime: 'image/png',
      alt: '',
      width: 1,
      height: 1,
      ocr: null,
      crop: null,
    });
    const broken = { ...data, blocks: [image], placements: [], assets: [] };
    await expect(readBackup(await createBackup(broken))).rejects.toMatchObject({
      code: 'backup.invalid',
    });
    const declared = await readBackup(await createBackup({ ...broken, missingAssets: [assetId] }));
    expect(declared.data.blocks[0]!.id).toBe(image.id);
    expect(declared.data.missingAssets).toEqual([assetId]);
    await expect(
      readBackup(await createBackup({ ...data, missingAssets: [assetId] })),
    ).rejects.toMatchObject({ code: 'backup.invalid' });
  });

  it('rejects tampered content and traversal paths', async () => {
    const tampered = zipSync({
      'manifest.json': strToU8(
        JSON.stringify({
          format: 'omnory.backup',
          formatVersion: 1,
          schemaVersion: 1,
          createdAt: 'x',
          counts: { blocks: 0, placements: 0, connectors: 0, revisions: 0, assets: 0 },
          files: { 'data/blocks.json': { sha256: 'c'.repeat(64), size: 2 } },
        }),
      ),
      'data/blocks.json': strToU8('[]'),
    });
    await expect(readBackup(tampered)).rejects.toMatchObject({ code: 'backup.checksum' });
    const evil = zipSync({ '../evil.txt': strToU8('x'), 'manifest.json': strToU8('{}') });
    await expect(readBackup(evil)).rejects.toMatchObject({ code: 'backup.invalid' });
  });
});

describe('markdown input', () => {
  it('converts headings, tasks, code fences and safe links', async () => {
    const { markdownToRich, looksLikeMarkdown } = await import('./markdown-in');
    const md =
      '# Plano\n\n- [x] feito\n- [ ] pendente\n\n```ts\nconst a = 1;\n```\n\nVer [site](https://example.com) e [mal](javascript:alert(1))';
    expect(looksLikeMarkdown(md)).toBe(true);
    const doc = markdownToRich(md);
    const types = (doc.content ?? []).map((n) => n.type);
    expect(types).toEqual(['heading', 'taskList', 'codeBlock', 'paragraph']);
    const links = JSON.stringify(doc);
    expect(links).toContain('https://example.com');
    expect(links).not.toContain('"href":"javascript');
  });
});

describe('docx', () => {
  it('produces a valid OOXML package preserving structure and accents', async () => {
    const { exportDocx } = await import('./docx');
    const { unzipSync, strFromU8 } = await import('fflate');
    const rich = makeBlock({
      kind: 'text',
      doc: {
        type: 'doc',
        content: [
          {
            type: 'heading',
            attrs: { level: 1 },
            content: [{ type: 'text', text: 'Relatório & <análise>' }],
          },
          {
            type: 'bulletList',
            content: [
              {
                type: 'listItem',
                content: [
                  {
                    type: 'paragraph',
                    content: [{ type: 'text', text: 'ação', marks: [{ type: 'bold' }] }],
                  },
                ],
              },
            ],
          },
        ],
      },
    });
    const table = makeBlock({
      kind: 'table',
      header: true,
      rows: [
        ['a', 'b'],
        ['1', '2'],
      ],
    });
    const result = await exportDocx(
      ctx([item(rich), item(table), item(makeBlock(codeContent('let x = 1;')))]),
      'Teste',
    );
    const files = unzipSync(result.data);
    expect(Object.keys(files)).toEqual(
      expect.arrayContaining([
        '[Content_Types].xml',
        'word/document.xml',
        'word/styles.xml',
        '_rels/.rels',
      ]),
    );
    const doc = strFromU8(files['word/document.xml']!);
    expect(doc).toContain('Relatório &amp; &lt;análise&gt;');
    expect(doc).toContain('w:val="Heading1"');
    expect(doc).toContain('<w:tbl>');
    expect(doc).toContain('w:val="Code"');
    expect(doc.match(/<w:p>/g)?.length).toBeGreaterThan(3);
  });
});
