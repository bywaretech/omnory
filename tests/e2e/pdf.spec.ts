import { expect, test, type Page, type Download } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { openFresh, makePdf, pasteFile, pasteScannedPdf, search, settle } from './helpers';
const sentences = [
  'Pagina um: leitura local original.',
  'Pagina dois: NavegacaoSecreta.',
  'Pagina tres: NavegacaoSecreta.',
];
async function importPdf(page: Page) {
  const source = makePdf(sentences);
  await pasteFile(page, 'leitura.pdf', 'application/pdf', source);
  await expect(page.locator('.block[data-kind=file]')).toBeVisible();
  await settle(page);
  return source;
}
async function openReader(page: Page) {
  await page.getByRole('button', { name: 'Ler PDF', exact: true }).click();
  const reader = page.getByRole('dialog', { name: 'leitura.pdf', exact: true });
  await expect(reader.getByLabel('Número da página', { exact: true })).toBeVisible();
  return reader;
}
async function downloadedBytes(download: Download) {
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

test('local PDF reader renders one bounded page at a time with selectable text, zoom, rotation and original download', async ({
  page,
}) => {
  const errors = await openFresh(page),
    external: string[] = [];
  page.on('request', (r) => {
    if (!r.url().startsWith('http://127.0.0.1:4173') && !/^(blob:|data:)/.test(r.url()))
      external.push(r.url());
  });
  const source = await importPdf(page),
    reader = await openReader(page);
  await expect(reader.locator('.pdf-text-layer')).toContainText(sentences[0]!);
  expect(
    await reader.locator('.pdf-paper canvas').evaluate((c) => {
      const canvas = c as HTMLCanvasElement,
        pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
      return pixels.some((n, i) => i % 4 !== 3 && n < 100);
    }),
  ).toBe(true);
  const span = reader.locator('.pdf-text-layer span').filter({ hasText: sentences[0]! });
  const box = (await span.boundingBox())!,
    paper = (await reader.locator('.pdf-paper').boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(paper.x);
  expect(box.y).toBeGreaterThanOrEqual(paper.y);
  await span.evaluate((e) => {
    const range = document.createRange();
    range.setStart(e.firstChild!, 0);
    range.setEnd(e.firstChild!, 15);
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
  });
  const save = reader.getByRole('button', { name: 'Salvar seleção TXT', exact: true });
  await expect(save).toBeEnabled();
  const [text] = await Promise.all([page.waitForEvent('download'), save.click()]);
  expect((await downloadedBytes(text)).toString('utf8')).toBe(sentences[0]!.slice(0, 15));
  await reader.getByRole('button', { name: 'Próxima página', exact: true }).click();
  await expect(reader.locator('.pdf-text-layer')).toContainText(sentences[1]!);
  await expect(reader.locator('.pdf-paper canvas')).toHaveCount(1);
  await expect(save).toBeDisabled();
  await reader.getByLabel('Número da página', { exact: true }).fill('3');
  await reader.getByLabel('Número da página', { exact: true }).press('Enter');
  await expect(reader.locator('.pdf-text-layer')).toContainText(sentences[2]!);
  await reader.getByRole('combobox', { name: 'Zoom do PDF', exact: true }).selectOption('200');
  await expect(reader.locator('.pdf-text-layer')).toContainText(sentences[2]!);
  const dimensions = await reader
    .locator('.pdf-paper canvas')
    .evaluate((c) => [(c as HTMLCanvasElement).width, (c as HTMLCanvasElement).height]);
  expect(dimensions[0]! * dimensions[1]!).toBeLessThanOrEqual(4_000_000);
  await reader.getByRole('button', { name: 'Girar página', exact: true }).click();
  await expect(reader.locator('.pdf-text-layer')).toContainText(sentences[2]!);
  await expect
    .poll(async () => {
      const r = (await reader.locator('.pdf-paper').boundingBox())!;
      return r.width > r.height;
    })
    .toBe(true);
  for (let n = 0; n < 3; n++)
    await reader.getByRole('button', { name: 'Girar página', exact: true }).click();
  await reader.getByRole('combobox', { name: 'Zoom do PDF', exact: true }).selectOption('fit');
  await expect(reader.locator('.pdf-text-layer')).toContainText(sentences[2]!);
  if (process.env['SCREENSHOTS'] && test.info().project.name === 'chromium')
    await page.screenshot({ path: 'test-results/screenshots/30-leitor-pdf.png' });
  const [original] = await Promise.all([
    page.waitForEvent('download'),
    reader.getByRole('button', { name: 'Baixar original', exact: true }).click(),
  ]);
  expect((await downloadedBytes(original)).toString('utf8')).toBe(source);
  await reader.getByRole('button', { name: 'Concluído', exact: true }).click();
  await expect(page.locator('.pdf-reader')).toHaveCount(0);
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});

test('PDF search opens the matching page and in-document search cycles matching pages', async ({
  page,
}) => {
  const errors = await openFresh(page);
  await importPdf(page);
  await search(page, 'NavegacaoSecreta');
  const hit = page.locator('.search-hit').first();
  await expect(hit).toContainText('p. 2');
  await page.keyboard.press('ControlOrMeta+Enter');
  const reader = page.getByRole('dialog', { name: 'leitura.pdf', exact: true });
  await expect(reader.getByLabel('Número da página', { exact: true })).toHaveValue('2');
  await expect(reader.locator('.pdf-text-layer')).toContainText(sentences[1]!);
  await expect(
    reader.getByRole('status').filter({ hasText: '2 páginas encontradas' }),
  ).toBeVisible();
  await reader.getByRole('button', { name: 'Próxima página com resultado', exact: true }).click();
  await expect(reader.getByLabel('Número da página', { exact: true })).toHaveValue('3');
  await reader.getByRole('button', { name: 'Próxima página com resultado', exact: true }).click();
  await expect(reader.getByLabel('Número da página', { exact: true })).toHaveValue('2');
  await reader.getByRole('button', { name: 'Texto da página', exact: true }).click();
  await expect(reader.getByLabel('Texto da página 2', { exact: true })).toContainText(
    sentences[1]!,
  );
  expect(errors).toEqual([]);
});

test('invalid PDFs fail within the reader, retain their original and allow closing and reopening', async ({
  page,
}) => {
  const errors = await openFresh(page);
  await pasteFile(page, 'invalid.pdf', 'application/pdf', 'corrupted-PDF-original');
  await page.getByRole('button', { name: 'Ler PDF', exact: true }).click();
  const reader = page.getByRole('dialog', { name: 'invalid.pdf', exact: true });
  await expect(reader).toContainText('Não foi possível abrir este PDF');
  const [original] = await Promise.all([
    page.waitForEvent('download'),
    reader.getByRole('button', { name: 'Baixar original', exact: true }).click(),
  ]);
  expect((await downloadedBytes(original)).toString()).toBe('corrupted-PDF-original');
  await page.keyboard.press('Escape');
  await expect(reader).not.toBeVisible();
  await page.getByRole('button', { name: 'Ler PDF', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'invalid.pdf', exact: true })).toContainText(
    'Não foi possível abrir este PDF',
  );
  expect(errors).toEqual([]);
});

test('password protected PDFs request a session password, reject a wrong one and read locally', async ({
  page,
}) => {
  const errors = await openFresh(page);
  const bytes = await readFile(new URL('../fixtures/password.pdf', import.meta.url));
  await page.evaluate(
    (data) => {
      const transfer = new DataTransfer();
      transfer.items.add(
        new File([new Uint8Array(data)], 'protected.pdf', { type: 'application/pdf' }),
      );
      window.dispatchPaste(transfer);
    },
    [...bytes],
  );
  await page.getByRole('button', { name: 'Ler PDF', exact: true }).click();
  const reader = page.getByRole('dialog', { name: 'protected.pdf', exact: true });
  await expect(reader).toContainText('Este PDF exige senha');
  await expect(reader.getByLabel('Senha do PDF', { exact: true })).toBeFocused();
  await reader.getByLabel('Senha do PDF', { exact: true }).fill('wrong');
  await reader.getByRole('button', { name: 'Abrir PDF', exact: true }).click();
  await expect(reader.getByRole('alert')).toContainText('A senha não abriu este PDF');
  await expect(reader.getByLabel('Senha do PDF', { exact: true })).toBeFocused();
  if (process.env['SCREENSHOTS'] && test.info().project.name === 'chromium')
    await page.screenshot({ path: 'test-results/screenshots/32-pdf-protegido.png' });
  await reader.getByLabel('Senha do PDF', { exact: true }).fill('leitura-local');
  await reader.getByRole('button', { name: 'Abrir PDF', exact: true }).click();
  await expect(reader.getByLabel('Número da página', { exact: true })).toHaveValue('1');
  await expect(reader).toContainText('Esta página não tem texto selecionável');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Ler PDF', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'protected.pdf', exact: true })).toContainText(
    'Este PDF exige senha',
  );
  expect(errors).toEqual([]);
});

test('scanned PDF pages expose indexed OCR separately and remain usable in a narrow viewport', async ({
  page,
}) => {
  const errors = await openFresh(page);
  await pasteScannedPdf(page, ['DOCUMENTO DIGITALIZADO', 'Leitura local acessivel']);
  await search(page, 'acessivel');
  await expect(page.locator('.search-hit').first()).toContainText('via OCR');
  await page.keyboard.press('ControlOrMeta+Enter');
  const reader = page.getByRole('dialog', { name: 'digitalizado.pdf', exact: true });
  await expect(reader.getByRole('button', { name: 'Texto da página', exact: true })).toBeEnabled();
  await reader.getByRole('button', { name: 'Texto da página', exact: true }).click();
  await expect(reader.getByLabel('Texto da página 1', { exact: true })).toContainText(
    /DIGITALIZADO/i,
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    reader.getByRole('button', { name: 'Baixar original', exact: true }),
  ).toBeInViewport();
  await expect(reader.getByRole('button', { name: 'Concluído', exact: true })).toBeInViewport();
  if (process.env['SCREENSHOTS'] && test.info().project.name === 'chromium')
    await page.screenshot({ path: 'test-results/screenshots/31-pdf-ocr-390.png' });
  expect(errors).toEqual([]);
});

test('locking the vault removes the PDF reader and terminates its document worker', async ({
  page,
}) => {
  await openFresh(page);
  await importPdf(page);
  await expect(page.locator('.block[data-kind=file]')).toContainText('3 páginas');
  await page.keyboard.press('ControlOrMeta+,');
  await page.getByRole('tab', { name: 'Privacidade', exact: true }).click();
  await page.getByRole('button', { name: 'Ativar proteção…', exact: true }).click();
  await page.locator('input[type=password]').nth(0).fill('senha-local-segura');
  await page.locator('input[type=password]').nth(1).fill('senha-local-segura');
  await page.getByRole('button', { name: 'Confirmar', exact: true }).click();
  await expect(page.locator('.recovery-code')).toBeVisible({ timeout: 20000 });
  await page.getByRole('button', { name: 'Guardei a chave', exact: true }).click();
  const workers: { closed: boolean }[] = [];
  page.on('worker', (worker) => {
    if (worker.url().includes('pdf.worker')) {
      const status = { closed: false };
      workers.push(status);
      worker.on('close', () => {
        status.closed = true;
      });
    }
  });
  const reader = await openReader(page);
  await expect(reader.locator('.pdf-text-layer')).toContainText(sentences[0]!);
  expect(workers.length).toBeGreaterThan(0);
  await page.keyboard.press('ControlOrMeta+Shift+l');
  await expect(page.locator('.lock-screen')).toBeVisible();
  await expect(page.locator('.pdf-reader')).toHaveCount(0);
  await expect(page.getByText(sentences[0]!, { exact: true })).toHaveCount(0);
  await expect.poll(() => workers.every((w) => w.closed)).toBe(true);
});

test('PDF open actions and links stay inert inside the local reader', async ({ page }) => {
  const errors = await openFresh(page),
    external: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('example.com')) external.push(r.url());
  });
  const action = Buffer.from('fetch("https://example.com/private-pdf")').toString('hex');
  await pasteFile(
    page,
    'inert.pdf',
    'application/pdf',
    makePdf(['Documento sem acoes ativas.'], `/OpenAction << /S /JavaScript /JS <${action}> >>`),
  );
  await page.getByRole('button', { name: 'Ler PDF', exact: true }).click();
  const reader = page.getByRole('dialog', { name: 'inert.pdf', exact: true });
  await expect(reader.locator('.pdf-text-layer')).toContainText('Documento sem acoes ativas.');
  await expect(reader.locator('iframe,object,embed,.annotationLayer,a')).toHaveCount(0);
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});

test('high resolution A4 scans remain visible and searchable instead of being discarded by the raster limit', async ({
  page,
}) => {
  const errors = await openFresh(page);
  await pasteScannedPdf(page, ['FATURA A4 673291'], 'a4');
  await page.getByRole('button', { name: 'Ler PDF', exact: true }).click();
  const reader = page.getByRole('dialog', { name: 'digitalizado.pdf', exact: true });
  await expect(reader.locator('.pdf-paper canvas')).toBeVisible();
  await expect(reader.locator('.pdf-page-status [role=status]')).toHaveCount(0);
  expect(
    await reader.locator('.pdf-paper canvas').evaluate((c) => {
      const canvas = c as HTMLCanvasElement;
      return canvas
        .getContext('2d')!
        .getImageData(0, 0, canvas.width, canvas.height)
        .data.some((n, i) => i % 4 !== 3 && n < 100);
    }),
  ).toBe(true);
  await expect(reader.locator('.pdf-paper canvas')).toHaveCount(1);
  await expect(reader.getByRole('button', { name: 'Texto da página', exact: true })).toBeEnabled({
    timeout: 20000,
  });
  await reader.getByRole('button', { name: 'Texto da página', exact: true }).click();
  await expect(reader.getByLabel('Texto da página 1', { exact: true })).toContainText('673291');
  expect(errors).toEqual([]);
});
