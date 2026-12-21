import { expect, test, type Page } from '@playwright/test';
import { unlockPro } from './account-helpers';
import { openFresh, settle, paste, makePdf } from './helpers';
async function catalog(page: Page) {
  await page.getByRole('button', { name: 'Miniaplicativos', exact: true }).click();
}
async function launch(page: Page, name: string) {
  await catalog(page);
  await page
    .locator('.miniapp-tile')
    .filter({ has: page.getByText(name, { exact: true }) })
    .click();
}

test('a user-built calculator persists on the canvas and remains usable after reload', async ({
  page,
}) => {
  const errors = await openFresh(page);
  await launch(page, 'Criar meu aplicativo');
  await page.getByLabel('Nome do aplicativo', { exact: true }).fill('Preço com margem');
  await page.getByRole('combobox', { name: 'Tipo', exact: true }).selectOption('calculator');
  await page.getByRole('button', { name: 'Criar aplicativo no quadro', exact: true }).click();
  await page.getByLabel('Valor', { exact: true }).fill('25');
  await expect(page.locator('.miniapp-result')).toHaveText('50');
  await page.getByRole('button', { name: 'Concluído', exact: true }).click();
  await settle(page);
  await expect(page.locator('.miniapp-preview')).toContainText('Preço com margem');
  await page.reload();
  await page
    .locator('.miniapp-preview')
    .getByRole('button', { name: 'Abrir aplicativo ↗' })
    .click();
  await expect(page.getByLabel('Valor', { exact: true })).toHaveValue('25');
  await expect(page.locator('.miniapp-result')).toHaveText('50');
  expect(errors).toEqual([]);
});

test('Sheets calculates references, flags cycles and exports actual CSV', async ({ page }) => {
  await openFresh(page);
  await launch(page, 'Sheets');
  await page.getByLabel('Célula A1', { exact: true }).fill('7');
  await page.getByLabel('Célula B1', { exact: true }).fill('6');
  await page.getByLabel('Célula C1', { exact: true }).fill('=A1*B1');
  await page.getByLabel('Célula D1', { exact: true }).focus();
  await expect(page.getByLabel('Célula C1', { exact: true })).toHaveValue('42');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('.ma-toolbar').getByRole('button', { name: 'Exportar', exact: true }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('Sheets.csv');
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
  expect(Buffer.concat(chunks).toString()).toContain('7,6,42');
  await page.getByLabel('Célula A1', { exact: true }).fill('=A1');
  await page.getByLabel('Célula D1', { exact: true }).focus();
  await expect(page.getByLabel('Célula A1', { exact: true })).toHaveValue('#ERRO');
});

test('Sheets fills formulas across rows, selects ranges and undoes bulk edits', async ({
  page,
  browserName,
}) => {
  await openFresh(page);
  await launch(page, 'Sheets');
  const cell = (name: string) => page.getByLabel(`Célula ${name}`, { exact: true });
  for (const [name, value] of <[string, string][]>[
    ['A1', '1'],
    ['B1', '2'],
    ['A2', '3'],
    ['B2', '4'],
    ['A3', '5'],
    ['B3', '6'],
  ])
    await cell(name).fill(value);
  await cell('C1').fill('=soma(a1:b1)');
  await cell('D1').focus();
  await expect(cell('C1')).toHaveValue('3');

  await cell('C1').click();
  const handle = page.locator('.ma-fill-handle');
  const from = (await handle.boundingBox())!;
  const to = (await page.locator('td[data-pos="2:2"]').boundingBox())!;
  await page.mouse.move(from.x + 4, from.y + 4);
  await page.mouse.down();
  await page.mouse.move(to.x + 20, to.y + 15, { steps: 6 });
  await page.mouse.up();
  await expect(cell('C2')).toHaveValue('7');
  await expect(cell('C3')).toHaveValue('11');
  await cell('C3').focus();
  await expect(cell('C3')).toHaveValue('=soma(A3:B3)');

  await cell('C1').click();
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+ArrowDown');
  await expect(page.locator('.ma-namebox')).toHaveText('C1:C3');
  await expect(page.locator('.ma-statusbar, .app-statusbar').first()).toContainText('21');

  await cell('D1').fill('=A1*10');
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('ControlOrMeta+d');
  await cell('E1').focus();
  await expect(cell('D3')).toHaveValue('50');
  await cell('D2').focus();
  await page.keyboard.press('ControlOrMeta+z');
  await cell('E1').focus();
  await expect(cell('D3')).toHaveValue('');
  await expect(cell('D1')).toHaveValue('10');

  await cell('A1').click();
  await page.mouse.move(0, 0);
  const a1 = (await page.locator('td[data-pos="0:0"]').boundingBox())!;
  const b2 = (await page.locator('td[data-pos="1:1"]').boundingBox())!;
  await page.mouse.move(a1.x + 10, a1.y + 10);
  await page.mouse.down();
  await page.mouse.move(b2.x + 20, b2.y + 15, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator('.ma-namebox')).toHaveText('A1:B2');
  await page.keyboard.press('Delete');
  await cell('E1').focus();
  await expect(cell('C1')).toHaveValue('0');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(cell('C1')).toHaveValue('3');

  if (browserName !== 'chromium') return;
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await cell('C1').click();
  await page.keyboard.press('ControlOrMeta+c');
  await cell('E2').click();
  await page.keyboard.press('ControlOrMeta+v');
  await cell('E1').focus();
  await expect(cell('E2')).toHaveValue('7');
});

test('Code Studio has persistent files and exports a project ZIP', async ({ page }) => {
  await openFresh(page);
  await unlockPro(page);
  await launch(page, 'Code Studio');
  await page.getByRole('button', { name: 'Novo arquivo', exact: true }).click();
  await page.getByLabel('Nome do arquivo', { exact: true }).fill('notes.txt');
  await page.locator('.miniapp-code .cm-content').fill('arquivo independente');
  await page.getByRole('tab', { name: 'main.ts', exact: true }).click();
  await expect(page.locator('.miniapp-code .cm-content')).toContainText('Seu projeto começa aqui');
  await page.getByRole('tab', { name: 'notes.txt', exact: true }).click();
  await expect(page.locator('.miniapp-code .cm-content')).toHaveText('arquivo independente');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('.ma-toolbar').getByRole('button', { name: 'Exportar', exact: true }).click(),
  ]);
  // WebKit on Linux replaces spaces in the suggested name with underscores.
  expect(download.suggestedFilename()).toMatch(/^Code[ _]Studio\.zip$/);
});

test('visual text automation previews a pipeline and creates a derived object', async ({
  page,
}) => {
  await openFresh(page);
  await unlockPro(page);
  await launch(page, 'Automação local');
  await page.getByLabel('Entrada', { exact: true }).fill('  ab\nab\ncd ');
  await page.getByRole('combobox', { name: 'Adicionar etapa', exact: true }).selectOption('trim');
  await page
    .getByRole('combobox', { name: 'Adicionar etapa', exact: true })
    .selectOption('deduplicate');
  await page
    .getByRole('combobox', { name: 'Adicionar etapa', exact: true })
    .selectOption('uppercase');
  await expect(page.getByRole('textbox', { name: 'Prévia do resultado', exact: true })).toHaveValue(
    'AB\nCD',
  );
  await page.getByRole('button', { name: 'Criar resultado no quadro', exact: true }).click();
  await page.getByRole('button', { name: 'Concluído', exact: true }).click();
  await expect(page.locator('.block')).toHaveCount(2);
  await expect(page.locator('.block-code').filter({ hasText: 'AB' })).toHaveCount(1);
});

test('Live Object reads another block through a stable identity', async ({ page }) => {
  await openFresh(page);
  await unlockPro(page);
  await paste(page, '12');
  await settle(page);
  await launch(page, 'Live Object');
  await page
    .getByRole('combobox', { name: 'Objeto de origem', exact: true })
    .selectOption({ label: '12' });
  await page.getByLabel('Fórmula (variável: valor)', { exact: true }).fill('valor*3');
  await expect(page.locator('.miniapp-result')).toHaveText('36');
});

test('PDF Studio creates a new rotated PDF and preserves the original', async ({ page }) => {
  await openFresh(page);
  await catalog(page);
  await page.locator('#miniapp-import-pdf').setInputFiles({
    name: 'source.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(makePdf(['First', 'Second'])),
  });
  await page.locator('.pdf-tools summary').click();
  await page.getByLabel('Páginas do original (vazio = todas)', { exact: true }).fill('2');
  await page
    .getByRole('combobox', { name: 'Rotação aplicada ao resultado', exact: true })
    .selectOption('90');
  await page.getByRole('button', { name: 'Criar PDF no quadro', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Criar PDF no quadro', exact: true }),
  ).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(page.locator('.block')).toHaveCount(2);
});

test('a custom app can be exported and imported as an independent instance', async ({ page }) => {
  await openFresh(page);
  await launch(page, 'Calculadora');
  const keypad = (name: string) => page.getByRole('button', { name, exact: true }).click();
  for (const key of ['2', 'Multiplicar', '8']) await keypad(key);
  await expect(page.locator('.ma-calc-preview')).toHaveText('= 16');
  await keypad('Igual');
  await expect(page.locator('.miniapp-result')).toHaveText('16');
  await expect(page.getByRole('button', { name: 'Usar 16', exact: true })).toBeVisible();
  await page.locator('.ma-calc-device').press('Backspace');
  await page.locator('.ma-calc-device').press('2');
  await page.locator('.ma-calc-device').press('*');
  await page.locator('.ma-calc-device').press('8');
  await page.locator('.ma-calc-device').press('Enter');
  await expect(page.locator('.miniapp-result')).toHaveText('16');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Exportar', exact: true }).click(),
  ]);
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
  await page.getByRole('button', { name: 'Concluído', exact: true }).click();
  await catalog(page);
  await page
    .getByLabel('Importar aplicativo Omnory (.miniapp.json)', { exact: true })
    .setInputFiles({
      name: 'copy.miniapp.json',
      mimeType: 'application/json',
      buffer: Buffer.concat(chunks),
    });
  await expect(page.locator('.miniapp-result')).toHaveText('16');
  for (const key of ['Limpar', '2', 'Multiplicar', '1', '0', 'Igual'])
    await page.getByRole('button', { name: key, exact: true }).click();
  await expect(page.locator('.miniapp-result')).toHaveText('20');
  await page.getByRole('button', { name: 'Concluído', exact: true }).click();
  await expect(page.locator('.miniapp-preview')).toHaveCount(2);
  await expect(page.locator('.miniapp-preview output')).toHaveText(['16', '20']);
});

test('Writer retains its identity and content when closed and reopened', async ({ page }) => {
  await openFresh(page);
  await launch(page, 'Writer');
  await page.locator('.ProseMirror').fill('Uma ideia para desenvolver');
  await page.getByRole('button', { name: 'Concluído', exact: true }).click();
  await expect(page.locator('.writer-card')).toContainText('Uma ideia para desenvolver');
  await settle(page);
  await page.reload();
  await expect(page.locator('.writer-card')).toContainText('Uma ideia para desenvolver');
  await page.locator('.writer-card').dblclick();
  await expect(page.locator('.ProseMirror')).toContainText('Uma ideia para desenvolver');
});
