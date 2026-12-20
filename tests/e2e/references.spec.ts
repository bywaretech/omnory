import { expect, test, type Page, type Download } from '@playwright/test';
import { openFresh, paste, settle } from './helpers';
const titles = ['Projeto Atlas', 'Decisoes de design', 'Notas externas'];
async function notes(page: Page) {
  for (const title of titles) await paste(page, title);
  await expect(page.locator('.block[data-kind=text]')).toHaveCount(3);
  await settle(page);
  await page.keyboard.press('ControlOrMeta+0');
  return page
    .locator('.block[data-kind=text]')
    .evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-block-id')!));
}
async function inspect(page: Page, id: string) {
  await page.keyboard.press('ControlOrMeta+0');
  await page.locator(`.block[data-block-id="${id}"]`).click();
  if (!(await page.locator('.inspector').isVisible()))
    await page.getByRole('button', { name: 'Inspector', exact: true }).click();
  return page.locator('.inspector');
}
async function link(page: Page, source: string, targetTitle: string) {
  const inspector = await inspect(page, source);
  await inspector.getByRole('button', { name: 'Adicionar referência', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Referenciar conteúdo', exact: true });
  await dialog
    .getByRole('textbox', { name: 'Buscar destino por título ou ID', exact: true })
    .fill(targetTitle);
  await dialog.getByRole('button', { name: `Referenciar: ${targetTitle}`, exact: true }).click();
  await expect(dialog).not.toBeVisible();
}
async function records(page: Page) {
  await expect(page.locator('.save-status')).toHaveAttribute('data-phase', /^(idle|saved)$/);
  return page.evaluate(
    () =>
      new Promise<{ id: string; references?: string[]; content: unknown }[]>((resolve, reject) => {
        const open = indexedDB.open('omnory');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result,
            r = db.transaction('blocks').objectStore('blocks').getAll();
          r.onsuccess = () => {
            db.close();
            resolve(
              r.result.map(
                (item: { v: { id: string; references?: string[]; content: unknown } }) => item.v,
              ),
            );
          };
          r.onerror = () => {
            db.close();
            reject(r.error);
          };
        };
      }),
  );
}
async function bytes(download: Download) {
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

test('references follow stable IDs through renaming, backlink navigation and gallery reveal with context return', async ({
  page,
}) => {
  const errors = await openFresh(page),
    ids = await notes(page);
  await link(page, ids[0]!, titles[1]!);
  const inspector = page.locator('.inspector');
  await inspector
    .getByRole('button', { name: `Abrir referência: ${titles[1]}`, exact: true })
    .click();
  let editor = page.getByRole('dialog').filter({ has: page.locator('.focus-body') });
  await editor.locator('.ProseMirror').focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText('Destino renomeado');
  await page.keyboard.press('Escape');
  await expect(
    inspector.getByRole('heading', { name: 'Referenciado por (1)', exact: true }),
  ).toBeVisible();
  await inspector.getByRole('button', { name: `Abrir origem: ${titles[0]}`, exact: true }).click();
  editor = page.getByRole('dialog').filter({ has: page.locator('.focus-body') });
  await expect(editor.locator('.ProseMirror')).toContainText(titles[0]!);
  await expect(
    editor.getByRole('button', { name: 'Abrir referência: Destino renomeado', exact: true }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  expect((await records(page)).find((b) => b.id === ids[0])?.references).toEqual([ids[1]]);
  await page.getByRole('radio', { name: 'Galeria', exact: true }).click();
  await inspector
    .getByRole('button', { name: 'Revelar referência: Destino renomeado', exact: true })
    .click();
  await expect(page.getByRole('radio', { name: 'Canvas', exact: true })).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('radio', { name: 'Galeria', exact: true })).toBeChecked();
  await page.getByRole('radio', { name: 'Canvas', exact: true }).click();
  await inspect(page, ids[1]!);
  await inspector.locator('.references-section').scrollIntoViewIfNeeded();
  if (process.env['SCREENSHOTS'] && test.info().project.name === 'chromium')
    await page.screenshot({ path: 'test-results/screenshots/33-backlinks.png' });
  await settle(page);
  await page.reload();
  await inspect(page, ids[0]!);
  await expect(
    page
      .locator('.inspector')
      .getByRole('button', { name: 'Abrir referência: Destino renomeado', exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test('reference removal is undoable and trash or permanent removal never silently rewires a destination', async ({
  page,
}) => {
  const errors = await openFresh(page),
    ids = await notes(page);
  await link(page, ids[0]!, titles[1]!);
  let inspector = page.locator('.inspector');
  await inspector
    .getByRole('button', { name: `Remover referência: ${titles[1]}`, exact: true })
    .click();
  await expect(
    inspector.getByRole('heading', { name: 'Referências (0)', exact: true }),
  ).toBeVisible();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(
    inspector.getByRole('heading', { name: 'Referências (1)', exact: true }),
  ).toBeVisible();
  await inspect(page, ids[1]!);
  await page.keyboard.press('Delete');
  await inspect(page, ids[0]!);
  await expect(inspector.locator('.reference-row')).toContainText('Na lixeira');
  expect((await records(page)).find((b) => b.id === ids[0])?.references).toEqual([ids[1]]);
  await page.getByRole('radio', { name: 'Lista', exact: true }).click();
  await page.getByRole('button', { name: 'Lixeira', exact: true }).click();
  await page
    .locator(`[data-row-id="${ids[1]}"]`)
    .getByRole('button', { name: 'Excluir definitivamente', exact: true })
    .click();
  await page.getByRole('radio', { name: 'Canvas', exact: true }).click();
  inspector = await inspect(page, ids[0]!);
  await expect(inspector.locator('.reference-row')).toContainText('Conteúdo indisponível');
  await expect(
    inspector.getByRole('button', { name: 'Abrir referência: Conteúdo indisponível', exact: true }),
  ).toBeDisabled();
  await inspector
    .getByRole('button', { name: 'Remover referência: Conteúdo indisponível', exact: true })
    .click();
  await expect(
    inspector.getByRole('heading', { name: 'Referências (0)', exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test('copy and paste remap selected references, retain external IDs and undo the entire paste in one step', async ({
  page,
}) => {
  const errors = await openFresh(page),
    ids = await notes(page);
  await link(page, ids[0]!, titles[1]!);
  await link(page, ids[0]!, titles[2]!);
  await page.getByRole('button', { name: 'Fechar inspector', exact: true }).click();
  await page.keyboard.press('ControlOrMeta+0');
  await page.locator(`[data-block-id="${ids[0]}"]`).click();
  await page.locator(`[data-block-id="${ids[1]}"]`).click({ modifiers: ['ControlOrMeta'] });
  const payload = await page.evaluate(() => {
    const data = new DataTransfer(),
      event = new Event('copy', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: data });
    document.dispatchEvent(event);
    return data.getData('application/x-omnory+json');
  });
  expect(
    JSON.parse(payload).items.find((item: { sourceId: string }) => item.sourceId === ids[0])
      .references,
  ).toEqual([ids[1], ids[2]]);
  await page.evaluate((raw) => {
    const data = new DataTransfer();
    data.setData('application/x-omnory+json', raw);
    window.dispatchPaste(data);
  }, payload);
  await expect(page.locator('.block[data-kind=text]')).toHaveCount(5);
  const all = await records(page),
    copies = all.filter((b) => !ids.includes(b.id)),
    source = copies.find((b) => b.references?.length),
    target = copies.find((b) => b.id !== source?.id);
  expect(source?.references).toEqual([target?.id, ids[2]]);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.locator('.block[data-kind=text]')).toHaveCount(3);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(page.locator('.block[data-kind=text]')).toHaveCount(5);
  await settle(page);
  await page.reload();
  expect((await records(page)).find((b) => b.id === source!.id)?.references).toEqual([
    target?.id,
    ids[2],
  ]);
  expect(errors).toEqual([]);
});

test('portable backup preserves relation IDs and rebuilds backlinks in a clean installation', async ({
  page,
  browser,
}) => {
  await openFresh(page);
  const ids = await notes(page);
  await link(page, ids[0]!, titles[1]!);
  await page.keyboard.press('ControlOrMeta+,');
  await page.getByRole('tab', { name: 'Dados', exact: true }).click();
  await page.getByRole('button', { name: 'Criar backup…', exact: true }).click();
  await page
    .getByRole('checkbox', { name: 'Cifrar backup com senha (recomendado)', exact: true })
    .uncheck();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Criar backup', exact: true }).click(),
  ]);
  const buffer = await bytes(download);
  const context = await browser.newContext({
    locale: 'pt-BR',
    viewport: { width: 1440, height: 900 },
  });
  try {
    const restored = await context.newPage();
    const errors = await openFresh(restored);
    await restored.keyboard.press('ControlOrMeta+,');
    await restored.getByRole('tab', { name: 'Dados', exact: true }).click();
    await restored.getByRole('button', { name: 'Restaurar backup…', exact: true }).click();
    const dialog = restored.getByRole('dialog', { name: 'Restaurar backup', exact: true });
    await dialog
      .locator('input[type=file]')
      .setInputFiles({ name: 'refs.omnory', mimeType: 'application/octet-stream', buffer });
    await expect(restored.getByText('Checksums conferidos', { exact: false })).toBeVisible();
    await dialog.getByRole('button', { name: 'Restaurar', exact: true }).click();
    await expect(restored.locator('.block[data-kind=text]')).toHaveCount(3);
    await inspect(restored, ids[1]!);
    await expect(
      restored
        .locator('.inspector')
        .getByRole('button', { name: `Abrir origem: ${titles[0]}`, exact: true }),
    ).toBeVisible();
    expect((await records(restored)).find((b) => b.id === ids[0])?.references).toEqual([ids[1]]);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

test('narrow picker is keyboard accessible, excludes the source and locked blocks cannot edit relations', async ({
  page,
}) => {
  const errors = await openFresh(page),
    ids = await notes(page);
  const inspector = await inspect(page, ids[0]!);
  await inspector.getByRole('button', { name: 'Adicionar referência', exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  const dialog = page.getByRole('dialog', { name: 'Referenciar conteúdo', exact: true });
  await expect(
    dialog.getByRole('button', { name: `Referenciar: ${titles[0]}`, exact: true }),
  ).toHaveCount(0);
  const input = dialog.getByRole('textbox', {
    name: 'Buscar destino por título ou ID',
    exact: true,
  });
  await expect(input).toBeFocused();
  await input.fill(titles[1]!);
  await input.press('ArrowDown');
  await expect(
    dialog.getByRole('button', { name: `Referenciar: ${titles[1]}`, exact: true }),
  ).toBeFocused();
  if (process.env['SCREENSHOTS'] && test.info().project.name === 'chromium')
    await page.screenshot({ path: 'test-results/screenshots/34-referenciar-390.png' });
  await page.keyboard.press('Enter');
  await expect(dialog).not.toBeVisible();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.keyboard.press('ControlOrMeta+0');
  await page.locator(`[data-block-id="${ids[0]}"]`).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Bloquear posição e edição', exact: true }).click();
  await expect(
    inspector.getByRole('button', { name: 'Adicionar referência', exact: true }),
  ).toBeDisabled();
  await expect(
    inspector.getByRole('button', { name: `Remover referência: ${titles[1]}`, exact: true }),
  ).toBeDisabled();
  expect(errors).toEqual([]);
});

test('document exports warn before dropping relation metadata while product JSON preserves it', async ({
  page,
}) => {
  const errors = await openFresh(page),
    ids = await notes(page);
  await link(page, ids[0]!, titles[1]!);
  await page.keyboard.press('ControlOrMeta+Shift+e');
  const dialog = page.getByRole('dialog', { name: 'Exportar', exact: true });
  await dialog.locator('label.format-option:has(input[value=txt])').click();
  await expect(dialog.getByRole('radio', { name: 'Texto (.txt)', exact: false })).toBeChecked();
  await dialog.getByRole('button', { name: 'Exportar', exact: true }).click();
  await expect(dialog).toContainText('As referências entre conteúdos não serão incluídas');
  const [txt] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Salvar mesmo assim', exact: true }).click(),
  ]);
  expect((await bytes(txt)).toString('utf8')).toBe(titles[0]);
  await page.keyboard.press('ControlOrMeta+Shift+e');
  const json = page.getByRole('dialog', { name: 'Exportar', exact: true });
  await json.locator('label.format-option:has(input[value=json])').click();
  await expect(json.locator('input[name=format][value=json]')).toBeChecked();
  const [data] = await Promise.all([
    page.waitForEvent('download'),
    json.getByRole('button', { name: 'Exportar', exact: true }).click(),
  ]);
  expect(JSON.parse((await bytes(data)).toString('utf8')).blocks[0].references).toEqual([ids[1]]);
  expect(errors).toEqual([]);
});

test('reference graph is encrypted with the block and backlinks rebuild only after unlocking', async ({
  page,
}) => {
  const errors = await openFresh(page),
    ids = await notes(page);
  await link(page, ids[0]!, titles[1]!);
  await settle(page);
  await page.keyboard.press('ControlOrMeta+,');
  await page.getByRole('tab', { name: 'Privacidade', exact: true }).click();
  await page.getByRole('button', { name: 'Ativar proteção…', exact: true }).click();
  await page.locator('input[type=password]').nth(0).fill('chave-ref-local-2026');
  await page.locator('input[type=password]').nth(1).fill('chave-ref-local-2026');
  await page.getByRole('button', { name: 'Confirmar', exact: true }).click();
  await expect(page.locator('.recovery-code')).toBeVisible({ timeout: 20000 });
  await page.getByRole('button', { name: 'Guardei a chave', exact: true }).click();
  const raw = await page.evaluate(
    (id) =>
      new Promise<Record<string, unknown>>((resolve, reject) => {
        const open = indexedDB.open('omnory');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result,
            r = db.transaction('blocks').objectStore('blocks').get(id);
          r.onsuccess = () => {
            db.close();
            resolve(r.result);
          };
          r.onerror = () => {
            db.close();
            reject(r.error);
          };
        };
      }),
    ids[0]!,
  );
  expect(raw).toHaveProperty('s');
  expect(raw).not.toHaveProperty('v');
  expect(JSON.stringify(raw)).not.toContain(ids[1]!);
  expect(JSON.stringify(raw)).not.toContain('references');
  await page.keyboard.press('ControlOrMeta+Shift+l');
  await expect(page.locator('.lock-screen')).toBeVisible();
  await expect(page.locator('.reference-row')).toHaveCount(0);
  await page.locator('input[type=password]').fill('chave-ref-local-2026');
  await page.getByRole('button', { name: 'Desbloquear', exact: true }).click();
  await expect(page.locator('.block')).toHaveCount(3, { timeout: 15000 });
  await inspect(page, ids[1]!);
  await expect(
    page
      .locator('.inspector')
      .getByRole('button', { name: `Abrir origem: ${titles[0]}`, exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
