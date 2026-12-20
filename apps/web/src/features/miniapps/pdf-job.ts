import { type Locale, type MessageKey, translate } from '../../i18n/core';
import { PDFDocument, degrees } from 'pdf-lib';
export async function transformPdf(
  inputs: Uint8Array[],
  ranges: string,
  rotation: number,
  locale: Locale = 'pt-BR',
): Promise<Uint8Array> {
  const tr = (key: MessageKey, params?: Record<string, string | number>) =>
    translate(locale, key, params);
  if (
    !inputs.length ||
    inputs.length > 10 ||
    inputs.reduce((n, b) => n + b.byteLength, 0) > 100_000_000
  )
    throw new Error(tr('tools.limitOf10FilesAnd100MbPerOperation'));
  if (![0, 90, 180, 270].includes(rotation)) throw new Error(tr('tools.invalidRotation'));
  const output = await PDFDocument.create();
  for (const [fileIndex, bytes] of inputs.entries()) {
    const source = await PDFDocument.load(bytes);
    const count = source.getPageCount();
    const indices: number[] = [];
    if (fileIndex === 0 && ranges.trim()) {
      for (const part of ranges.split(',')) {
        const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part.trim());
        if (!match) throw new Error(tr('tools.usePagesSuchAs135'));
        const start = Number(match[1]),
          end = Number(match[2] ?? match[1]);
        if (start < 1 || end < start || end > count || indices.length + end - start + 1 > 2000)
          throw new Error(tr('tools.invalidOrOversizedPageRange'));
        for (let n = start; n <= end; n++) indices.push(n - 1);
      }
    } else {
      if (count > 2000) throw new Error(tr('tools.limit2000PageLimit'));
      indices.push(...source.getPageIndices());
    }
    if (output.getPageCount() + indices.length > 2000)
      throw new Error(tr('tools.limit2000PageResultLimit'));
    for (const page of await output.copyPages(source, indices)) {
      page.setRotation(degrees((page.getRotation().angle + rotation) % 360));
      output.addPage(page);
    }
  }
  return output.save();
}
