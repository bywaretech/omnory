import { unlockPro } from './account-helpers';
import { expect, test, type Page } from '@playwright/test';
import { openFresh, paste, search, settle } from './helpers';

async function downloadText(page: Page, format: string) {
  await page.keyboard.press('ControlOrMeta+Shift+e');
  await page.locator(`input[name=format][value=${format}]`).check({ force: true });
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Exportar', exact: true }).click(),
  ]);
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

test('rich text tables can be created, edited with Tab, resized structurally and reopened', async ({
  page,
}) => {
  const errors = await openFresh(page);
  await page.mouse.click(520, 320);
  await expect(page.locator('.ProseMirror')).toBeFocused();
  await page.getByRole('button', { name: 'Inserir tabela', exact: true }).click();
  await expect(page.locator('.ProseMirror table tr')).toHaveCount(3);
  await page.locator('.ProseMirror th').first().click();
  for (const value of ['Nome', 'Valor', 'Nota', 'Ana', '42', 'Café']) {
    await page.keyboard.type(value);
    await page.keyboard.press('Tab');
  }
  await page.getByRole('button', { name: 'Linha', exact: true }).click();
  await expect(page.locator('.ProseMirror table tr')).toHaveCount(4);
  if (process.env['SCREENSHOTS'] && test.info().project.name === 'chromium')
    await page.screenshot({ path: 'test-results/screenshots/24-tabela-rich-text.png' });
  await page.keyboard.press('Escape');
  await expect(page.locator('.block .rt table')).toContainText('Café');
  await settle(page);
  await page.reload();
  await expect(page.locator('.block .rt table tr')).toHaveCount(4);
  await search(page, 'Café');
  await expect(page.locator('.search-hit').first()).toContainText('Café');
  await page.keyboard.press('Enter');
  const md = await downloadText(page, 'md');
  expect(md.toString('utf8')).toContain('| Ana | 42 | Café |');
  expect(errors).toEqual([]);
});

test('HTML table capture preserves cells and strips active content', async ({ page }) => {
  const errors = await openFresh(page);
  await unlockPro(page);
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData(
      'text/html',
      '<p>Relatório</p><table><tr><th>Nome</th><th>Total</th></tr><tr><td><strong>João</strong></td><td>125</td></tr></table><script>window.hostile=true</script>',
    );
    data.setData('text/plain', 'Relatório\nNome\tTotal\nJoão\t125');
    window.dispatchPaste(data);
  });
  await expect(page.locator('.block .rt table tr')).toHaveCount(2);
  await expect(page.locator('.block .rt td strong')).toHaveText('João');
  expect(await page.evaluate(() => Object.hasOwn(window, 'hostile'))).toBe(false);
  await page.locator('.block').click();
  const docx = await downloadText(page, 'docx');
  const { unzipSync, strFromU8 } = await import('fflate');
  const xml = strFromU8(unzipSync(new Uint8Array(docx))['word/document.xml']!);
  expect(xml).toContain('<w:tbl>');
  expect(xml).toContain('João');
  expect(errors).toEqual([]);
});

test('table sort is persistent, editable and reversible while retaining original row order', async ({
  page,
}) => {
  await openFresh(page);
  await paste(page, 'Nome\tValor\nBia\t10,50\nÁlvaro\t2,00\nAna\t1.200,50');
  const block = page.locator('.block[data-kind=table]');
  await block.click();
  await block.getByRole('combobox', { name: 'Ordenar por', exact: true }).selectOption('1');
  await block.getByRole('combobox', { name: 'Comparar como', exact: true }).selectOption('number');
  await expect(block.locator('tbody tr').first()).toContainText('Álvaro');
  if (process.env['SCREENSHOTS'] && test.info().project.name === 'chromium')
    await page.screenshot({ path: 'test-results/screenshots/25-tabela-ordenada.png' });
  await block.getByRole('button', { name: 'Crescente', exact: true }).click();
  await expect(block.locator('tbody tr').first()).toContainText('Ana');
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(block.locator('tbody tr').first()).toContainText('Álvaro');
  await settle(page);
  await page.reload();
  await expect(page.locator('.block[data-kind=table] tbody tr').first()).toContainText('Álvaro');
  await page.locator('.block[data-kind=table] tbody td').first().dblclick();
  await page.getByLabel('Linha 2, coluna 1', { exact: true }).fill('Álvaro editado');
  await page.keyboard.press('Escape');
  await expect(page.locator('.block[data-kind=table] tbody tr').first()).toContainText(
    'Álvaro editado',
  );
  await page.locator('.block[data-kind=table]').click();
  await page.getByRole('combobox', { name: 'Ordenar por', exact: true }).selectOption('-1');
  await expect(page.locator('.block[data-kind=table] tbody tr').first()).toContainText('Bia');
  await expect(page.locator('.block[data-kind=table] tbody tr').nth(1)).toContainText(
    'Álvaro editado',
  );
  await page.keyboard.press('Escape');
  await page.getByRole('radio', { name: 'Lista', exact: true }).click();
  await page.getByRole('listitem').first().focus();
  await page.keyboard.press('Enter');
  const focused = page.getByRole('dialog');
  await focused.getByRole('combobox', { name: 'Ordenar por', exact: true }).selectOption('1');
  await focused
    .getByRole('combobox', { name: 'Comparar como', exact: true })
    .selectOption('number');
  await expect(focused.getByLabel('Linha 2, coluna 1', { exact: true })).toHaveValue(
    'Álvaro editado',
  );
});

test('contextual table controls stay inside a narrow viewport during zoom', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await openFresh(page);
  await paste(page, 'Nome\tValor\nBia\t10\nAna\t2');
  await page.keyboard.press('ControlOrMeta+0');
  const block = page.locator('.block[data-kind=table]');
  await block.hover();
  await block.click();
  const toolbar = page.locator('.table-sort');
  await expect(
    toolbar.getByRole('combobox', { name: 'Ordenar por', exact: true }),
  ).toBeInViewport();
  await expect
    .poll(async () => {
      const box = (await toolbar.boundingBox())!;
      return box.x >= 7 && box.x + box.width <= 383 && box.y >= 48;
    })
    .toBe(true);
  if (process.env['SCREENSHOTS'] && test.info().project.name === 'chromium')
    await page.screenshot({ path: 'test-results/screenshots/26-tabela-janela-estreita.png' });
  await toolbar.getByRole('combobox', { name: 'Ordenar por', exact: true }).selectOption('1');
  await toolbar
    .getByRole('combobox', { name: 'Comparar como', exact: true })
    .selectOption('number');
  await expect(block.locator('tbody tr').first()).toContainText('Ana');
});
