import { describe, expect, it } from 'vitest';
import {
  contentSchema,
  newAssetId,
  contentToPlainText,
  docFromPlainText,
  isUuid,
  richToPlainText,
  uuidTimestamp,
  uuidv7,
} from './index';
import { normalizeUrlInput, parseSafeUrl } from './url';

describe('uuidv7', () => {
  it('produces sortable RFC 9562 identifiers', () => {
    const ids = Array.from({ length: 200 }, () => uuidv7());
    expect(ids.every(isUuid)).toBe(true);
    expect([...ids].sort()).toEqual(ids);
    expect(ids[0]![14]).toBe('7');
    expect(Math.abs(uuidTimestamp(ids[0]!) - Date.now())).toBeLessThan(5000);
  });
});

describe('rich text', () => {
  it('round-trips plain text preserving accents and blank lines', () => {
    const text = 'Olá, coração\n\nsegunda linha — ✓';
    expect(richToPlainText(docFromPlainText(text))).toBe(text);
  });

  it('flattens lists and tasks', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Título' }] },
        {
          type: 'taskList',
          content: [
            {
              type: 'taskItem',
              attrs: { checked: true },
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'feito' }] }],
            },
            {
              type: 'taskItem',
              attrs: { checked: false },
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'pendente' }] }],
            },
          ],
        },
      ],
    };
    expect(contentToPlainText({ kind: 'text', doc })).toBe('Título\n[x] feito\n[ ] pendente');
  });
});

describe('schemas', () => {
  it('rejects unknown content kinds', () => {
    expect(contentSchema.safeParse({ kind: 'script', source: 'x' }).success).toBe(false);
  });
});

describe('url safety', () => {
  it('only allows web and mail schemes', () => {
    expect(parseSafeUrl('javascript:alert(1)')).toBeNull();
    expect(parseSafeUrl('file:///etc/passwd')).toBeNull();
    expect(parseSafeUrl('https://example.com')?.host).toBe('example.com');
    expect(normalizeUrlInput('example.com/path')).toBe('https://example.com/path');
  });
});

describe('schema evolution', () => {
  it('accepts records written before optional fields existed', async () => {
    const { placementSchema } = await import('./schemas');
    const legacyPlacement = {
      id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b',
      view: 'canvas',
      x: 1,
      y: 2,
      w: 300,
      h: 80,
      z: 1,
      group: null,
      autoHeight: true,
    };
    const parsed = placementSchema.parse(legacyPlacement);
    expect(parsed.minH).toBeNull();
    expect(parsed.collapsed).toBe(false);
    const legacyImage = {
      kind: 'image',
      assetId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b',
      name: 'a.png',
      mime: 'image/png',
      alt: '',
      width: 10,
      height: 10,
    };
    expect(contentSchema.parse(legacyImage)).toMatchObject({ ocr: null, crop: null });
  });

  it('rejects crops outside the image', () => {
    const image = {
      kind: 'image',
      assetId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b',
      name: 'a.png',
      mime: 'image/png',
      alt: '',
      width: 10,
      height: 10,
      ocr: null,
      crop: { x: 0.8, y: 0, w: 0.5, h: 1 },
    };
    expect(contentSchema.safeParse(image).success).toBe(false);
  });
});

it('validates additive PDF page provenance without requiring it on older files', () => {
  const file = {
    kind: 'file',
    assetId: newAssetId(),
    name: 'scan.pdf',
    mime: 'application/pdf',
    size: 1,
    sha256: '0'.repeat(64),
    text: 'text',
    preview: null,
  };
  expect(contentSchema.safeParse(file).success).toBe(true);
  expect(
    contentSchema.parse({ ...file, pdf: { pages: 12, indexedPages: 5, ocrPages: [2, 4] } }),
  ).toMatchObject({ pdf: { pages: 12, indexedPages: 5, ocrPages: [2, 4] } });
  for (const pdf of [
    { pages: 1, indexedPages: 2, ocrPages: [] },
    { pages: 4, indexedPages: 3, ocrPages: [4] },
    { pages: 4, indexedPages: 4, ocrPages: [2, 2] },
  ])
    expect(contentSchema.safeParse({ ...file, pdf }).success).toBe(false);
});
