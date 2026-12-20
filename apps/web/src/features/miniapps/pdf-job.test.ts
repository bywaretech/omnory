import { expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { transformPdf } from './pdf-job';
it('extracts, reorders, rotates and merges pages while preserving source bytes', async () => {
  const a = await PDFDocument.create();
  a.addPage([100, 200]);
  a.addPage([300, 400]);
  const b = await PDFDocument.create();
  b.addPage([500, 600]);
  const original = await a.save();
  const result = await PDFDocument.load(await transformPdf([original, await b.save()], '2,1', 90));
  expect(result.getPageCount()).toBe(3);
  expect(result.getPage(0).getWidth()).toBe(300);
  expect(result.getPage(0).getRotation().angle).toBe(90);
  expect((await PDFDocument.load(original)).getPage(0).getWidth()).toBe(100);
  await expect(transformPdf([original], '3', 0)).rejects.toThrow();
  await expect(transformPdf([new Uint8Array([1, 2, 3])], '', 0)).rejects.toThrow();
});
