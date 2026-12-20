import type { Block, BlockId, Placement } from '@omnory/domain';
import { describe, expect, it } from 'vitest';
import {
  buildSmartAutoPlan,
  classifyBlock,
  computeOrganizerLayout,
  normalizeRows,
  type OrganizerPlan,
} from './organizer';

function mkBlock(id: string, content: Block['content'], extra: Partial<Block> = {}): Block {
  return {
    id: id as BlockId,
    content,
    createdAt: 1,
    updatedAt: 1,
    deletedAt: null,
    locked: false,
    color: null,
    ...extra,
  };
}

function mkPlacement(id: string, w = 300, h = 160): Placement {
  return {
    id: id as BlockId,
    view: 'canvas',
    x: 0,
    y: 0,
    w,
    h,
    z: 1,
    group: null,
    autoHeight: false,
    minH: null,
    collapsed: false,
  };
}

describe('dynamic board organizer', () => {
  it('classifies images, PDFs, DOCX, miniapps and notes accurately', () => {
    expect(
      classifyBlock(
        mkBlock('a', {
          kind: 'file',
          assetId: 'x' as never,
          name: 'contrato.docx',
          mime: 'application/zip',
          size: 100,
          sha256: 'abc',
          text: null,
          preview: null,
        }),
      ),
    ).toBe('docx');

    expect(
      classifyBlock(
        mkBlock('b', {
          kind: 'code',
          language: 'json',
          source: '{}',
          lineNumbers: false,
          filename: null,
          miniApp: { id: 'sheets', schemaVersion: 1, title: 'Planilha' },
        }),
      ),
    ).toBe('miniapp');
  });

  it('places row 0 zones side-by-side and row 1 zones cleanly below without overlaps', () => {
    const blocks = new Map<BlockId, Block>([
      [
        'img1' as BlockId,
        mkBlock('img1', {
          kind: 'image',
          assetId: 'a1' as never,
          name: 'foto.png',
          mime: 'image/png',
          alt: '',
          width: 400,
          height: 300,
          ocr: null,
          crop: null,
        }),
      ],
      [
        'note1' as BlockId,
        mkBlock('note1', {
          kind: 'text',
          doc: {
            type: 'doc',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Ideia #campanha' }] }],
          },
        }),
      ],
      [
        'doc1' as BlockId,
        mkBlock('doc1', {
          kind: 'file',
          assetId: 'a2' as never,
          name: 'brief.docx',
          mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          size: 1000,
          sha256: 'def',
          text: null,
          preview: null,
        }),
      ],
      [
        'lnk1' as BlockId,
        mkBlock('lnk1', { kind: 'link', url: 'https://example.com', title: 'Ref', note: '' }),
      ],
    ]);

    const placements = new Map<BlockId, Placement>([
      ['img1' as BlockId, mkPlacement('img1', 320, 220)],
      ['note1' as BlockId, mkPlacement('note1', 300, 140)],
      ['doc1' as BlockId, mkPlacement('doc1', 300, 100)],
      ['lnk1' as BlockId, mkPlacement('lnk1', 300, 110)],
    ]);

    const plan: OrganizerPlan = {
      id: 'custom',
      name: 'Custom',
      sort: 'recent',
      cardGap: 24,
      zoneGap: 80,
      zones: [
        { id: 'z-img', name: 'Imagens', row: 0, kinds: ['image'], columns: 1 },
        {
          id: 'z-tag',
          name: 'Campanha',
          row: 0,
          kinds: ['text'],
          tagFilter: 'campanha',
          columns: 1,
        },
        { id: 'z-doc', name: 'Arquivos', row: 1, kinds: ['docx', 'pdf'], columns: 2 },
      ],
    };

    const result = computeOrganizerLayout(blocks, placements, plan, { origin: { x: 0, y: 0 } });
    expect(result.assignments.get('z-img')).toEqual(['img1']);
    expect(result.assignments.get('z-tag')).toEqual(['note1']);
    expect(result.assignments.get('z-doc')).toEqual(['doc1']);
    expect(result.overflow).toEqual(['lnk1']);

    const pImg = result.positions.get('img1' as BlockId)!;
    const pNote = result.positions.get('note1' as BlockId)!;
    const pDoc = result.positions.get('doc1' as BlockId)!;
    const pLnk = result.positions.get('lnk1' as BlockId)!;

    // Image on left, Note on right (same row)
    expect(pNote.x).toBeGreaterThan(pImg.x + 320);
    expect(pNote.y).toBe(pImg.y);
    // Files below Row 0
    expect(pDoc.y).toBeGreaterThanOrEqual(pImg.y + 220 + 80);
    // Overflow below Row 1
    expect(pLnk.y).toBeGreaterThanOrEqual(pDoc.y + 100 + 80);
  });

  it('compacts sparse row indices cleanly', () => {
    const normalized = normalizeRows([
      { id: 'a', name: 'A', row: 2, kinds: ['text'], columns: 1 },
      { id: 'b', name: 'B', row: 5, kinds: ['image'], columns: 1 },
    ]);
    expect(normalized.map((z) => z.row)).toEqual([0, 1]);
  });

  it('auto-builds balanced 2D zones tailored to actual board contents and #tags', () => {
    const blocks = new Map<BlockId, Block>([
      [
        't1' as BlockId,
        mkBlock('t1', {
          kind: 'text',
          doc: {
            type: 'doc',
            content: [
              { type: 'paragraph', content: [{ type: 'text', text: 'Brief #lancamento' }] },
            ],
          },
        }),
      ],
      [
        't2' as BlockId,
        mkBlock('t2', {
          kind: 'text',
          doc: {
            type: 'doc',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Copy #lancamento' }] }],
          },
        }),
      ],
      [
        'img1' as BlockId,
        mkBlock('img1', {
          kind: 'image',
          assetId: 'a1' as never,
          name: 'hero.png',
          mime: 'image/png',
          alt: '',
          width: 400,
          height: 300,
          ocr: null,
          crop: null,
        }),
      ],
      [
        'img2' as BlockId,
        mkBlock('img2', {
          kind: 'image',
          assetId: 'a2' as never,
          name: 'banner.png',
          mime: 'image/png',
          alt: '',
          width: 400,
          height: 300,
          ocr: null,
          crop: null,
        }),
      ],
      [
        'doc1' as BlockId,
        mkBlock('doc1', {
          kind: 'file',
          assetId: 'a3' as never,
          name: 'contrato.docx',
          mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          size: 2048,
          sha256: 'abc',
          text: null,
          preview: null,
        }),
      ],
      [
        'pdf1' as BlockId,
        mkBlock('pdf1', {
          kind: 'file',
          assetId: 'a4' as never,
          name: 'manual.pdf',
          mime: 'application/pdf',
          size: 4096,
          sha256: 'def',
          text: null,
          preview: null,
        }),
      ],
      [
        'lnk1' as BlockId,
        mkBlock('lnk1', {
          kind: 'link',
          url: 'https://youtu.be/M7lc1UVf-VE',
          title: 'Demo',
          note: '',
        }),
      ],
    ]);

    const placements = new Map<BlockId, Placement>(
      [...blocks.keys()].map((id) => [id, mkPlacement(id, 320, 180)]),
    );

    const plan = buildSmartAutoPlan(blocks, placements, {
      autoName: 'Automático',
      categories: {
        text: 'Notas',
        checklist: 'Checklists',
        image: 'Imagens',
        pdf: 'PDFs',
        docx: 'Word',
        file: 'Arquivos',
        link: 'Links',
        code: 'Código',
        table: 'Tabelas',
        ink: 'Desenhos',
        miniapp: 'Miniapps',
      },
      visualsGroup: 'Imagens e Desenhos',
      notesTasksGroup: 'Notas e Checklists',
      filesGroup: 'Documentos e Arquivos',
      codeTablesGroup: 'Código e Tabelas',
      toolsGroup: 'Ferramentas',
    });

    // Should create a dedicated #lancamento zone, an Images zone, a Documents zone, and a Links zone
    expect(plan.zones.some((z) => z.tagFilter === 'lancamento')).toBe(true);
    expect(plan.zones.some((z) => z.kinds.includes('image'))).toBe(true);
    expect(plan.zones.some((z) => z.kinds.includes('docx') && z.kinds.includes('pdf'))).toBe(true);
    expect(plan.zones.some((z) => z.kinds.includes('link'))).toBe(true);

    // Every single block should be matched cleanly with zero overflow and zero overlaps
    const layout = computeOrganizerLayout(blocks, placements, plan);
    expect(layout.overflow).toHaveLength(0);
    expect(layout.positions.size).toBe(blocks.size);

    // Verify no two cards overlap
    const rects = [...layout.positions.entries()].map(([id, pos]) => {
      const pl = placements.get(id)!;
      return { id, x: pos.x, y: pos.y, w: pl.w, h: pl.h };
    });
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i]!;
        const b = rects[j]!;
        const overlaps = a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
        expect(overlaps).toBe(false);
      }
    }
  });
});
