declare global {
  interface Window {
    dispatchPaste: (data: DataTransfer) => void;
  }
}
function dispatchPaste(data: DataTransfer) {
  window.dispatchPaste(data);
}

import { expect, type Page } from '@playwright/test';

export async function openFresh(page: Page) {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') problems.push(msg.text());
  });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined });
  });
  await page.addInitScript({ content: DISPATCH_PASTE });
  await page.goto('/');
  await expect(page.locator('.empty-card')).toBeVisible();
  return problems;
}

const DISPATCH_PASTE = `window.dispatchPaste = (data) => {
  const event = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: data });
  document.dispatchEvent(event);
};`;

export async function paste(page: Page, text: string) {
  await page.evaluate((value) => {
    const data = new DataTransfer();
    data.setData('text/plain', value);
    dispatchPaste(data);
  }, text);
}

export async function pasteImage(page: Page, lines: string[]) {
  await page.evaluate(async (content) => {
    const canvas = new OffscreenCanvas(900, 80 + content.length * 70);
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.fillStyle = '#111';
    g.font = 'bold 52px Arial';
    content.forEach((line, i) => g.fillText(line, 40, 100 + i * 70));
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    const data = new DataTransfer();
    data.items.add(new File([blob], 'print.png', { type: 'image/png' }));
    dispatchPaste(data);
  }, lines);
}

export async function search(page: Page, query: string) {
  await page.keyboard.press('ControlOrMeta+k');
  await expect(page.locator('.search-input')).toBeFocused();
  await page.keyboard.type(query);
}

export const transforms = (page: Page) =>
  page.locator('.block').evaluateAll((els) => els.map((el) => (el as HTMLElement).style.transform));

export async function settle(page: Page) {
  await expect(page.locator('.save-status')).toHaveAttribute('data-phase', 'saved');
}

export function makePdf(pages: string[], catalogEntries = ''): string {
  const objects: string[] = [];
  const kids = pages.map((_, i) => `${3 + i * 2} 0 R`).join(' ');
  objects.push(`<< /Type /Catalog /Pages 2 0 R ${catalogEntries} >>`);
  objects.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  const fontId = 3 + pages.length * 2;
  pages.forEach((text, i) => {
    const stream = `BT /F1 24 Tf 72 720 Td (${text.replace(/[()\\]/g, '')}) Tj ET`;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${4 + i * 2} 0 R >>`,
    );
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) out += `${String(offset).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return out;
}

export async function pasteFile(page: Page, name: string, type: string, content: string) {
  await page.evaluate(
    ({ name: fileName, type: mime, content: body }) => {
      const data = new DataTransfer();
      data.items.add(new File([body], fileName, { type: mime }));
      dispatchPaste(data);
    },
    { name, type, content },
  );
}

export async function pasteScannedPdf(
  page: Page,
  lines: string[],
  resolution: 'normal' | 'a4' = 'normal',
) {
  await page.evaluate(
    async ({ lines: content, resolution }) => {
      const width = resolution === 'a4' ? 2600 : 1200,
        height = resolution === 'a4' ? 3500 : 400;
      const canvas = new OffscreenCanvas(width, height);
      const g = canvas.getContext('2d')!;
      g.fillStyle = '#fff';
      g.fillRect(0, 0, width, height);
      g.fillStyle = '#111';
      const font = resolution === 'a4' ? 180 : 64;
      g.font = `bold ${font}px Arial`;
      content.forEach((line, i) => g.fillText(line, 60, font * 2 + i * font * 1.6));
      const jpeg = new Uint8Array(
        await (await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.95 })).arrayBuffer(),
      );
      const enc = new TextEncoder();
      const parts: Uint8Array[] = [];
      const offsets: number[] = [];
      let length = 0;
      const push = (chunk: Uint8Array) => {
        parts.push(chunk);
        length += chunk.length;
      };
      const object = (n: number, body: Uint8Array[]) => {
        offsets[n] = length;
        push(enc.encode(`${n} 0 obj\n`));
        body.forEach(push);
        push(enc.encode('\nendobj\n'));
      };
      const renderedHeight = Math.min(792, (612 * height) / width);
      const draw = enc.encode(`q 612 0 0 ${renderedHeight} 0 ${792 - renderedHeight} cm /Im1 Do Q`);
      push(enc.encode('%PDF-1.4\n'));
      object(1, [enc.encode('<< /Type /Catalog /Pages 2 0 R >>')]);
      object(2, [enc.encode('<< /Type /Pages /Kids [3 0 R] /Count 1 >>')]);
      object(3, [
        enc.encode(
          '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Im1 4 0 R >> >> /Contents 5 0 R >>',
        ),
      ]);
      object(4, [
        enc.encode(
          `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`,
        ),
        jpeg,
        enc.encode('\nendstream'),
      ]);
      object(5, [
        enc.encode(`<< /Length ${draw.length} >>\nstream\n`),
        draw,
        enc.encode('\nendstream'),
      ]);
      const xref = length;
      let table = 'xref\n0 6\n0000000000 65535 f \n';
      for (let n = 1; n <= 5; n++) table += `${String(offsets[n]).padStart(10, '0')} 00000 n \n`;
      push(enc.encode(`${table}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`));
      const data = new DataTransfer();
      data.items.add(
        new File(parts as BlobPart[], 'digitalizado.pdf', { type: 'application/pdf' }),
      );
      window.dispatchPaste(data);
    },
    { lines, resolution },
  );
}
