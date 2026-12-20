import { expect, type Page, test } from '@playwright/test';
import { openFresh, paste, pasteImage, search, settle } from './helpers';

async function dataSettings(page: Page) {
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+,');
  await page.getByRole('tab', { name: 'Dados', exact: true }).click();
}

async function restoreFile(page: Page, buffer: Buffer) {
  await dataSettings(page);
  await page.getByRole('button', { name: 'Restaurar backup…' }).click();
  await page
    .getByRole('dialog', { name: 'Restaurar backup', exact: true })
    .locator('input[type=file]')
    .setInputFiles({ name: 'backup.omnory', mimeType: 'application/octet-stream', buffer });
  await expect(page.getByText('Checksums conferidos', { exact: false })).toBeVisible();
}

test('a portable backup restores IDs, image assets and collections in a clean installation', async ({
  page,
  browser,
}) => {
  await openFresh(page);
  await paste(page, 'Restauração com anexo e coleção');
  await pasteImage(page, ['Documento 4821']);
  await expect(page.locator('.block[data-kind=image] img')).toBeVisible();
  const ids = await page
    .locator('.block')
    .evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-block-id')).sort());
  await search(page, 'restauração');
  await page.getByRole('button', { name: 'Salvar como coleção' }).click();
  await settle(page);
  await dataSettings(page);
  await page.getByRole('button', { name: 'Criar backup…' }).click();
  await page.getByRole('checkbox', { name: 'Cifrar backup com senha (recomendado)' }).uncheck();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Criar backup', exact: true }).click(),
  ]);
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  const bytes = Buffer.concat(chunks);
  const context = await browser.newContext({
    locale: 'pt-BR',
    viewport: { width: 1440, height: 900 },
  });
  try {
    const restored = await context.newPage();
    await openFresh(restored);
    await restoreFile(restored, bytes);
    await restored.getByRole('radio', { name: 'Substituir tudo', exact: false }).check();
    await restored.getByRole('button', { name: 'Restaurar', exact: true }).click();
    await expect(restored.getByText('2 blocos restaurados', { exact: true })).toBeVisible();
    await expect(restored.locator('.block')).toHaveCount(2);
    expect(
      await restored
        .locator('.block')
        .evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-block-id')).sort()),
    ).toEqual(ids);
    await expect(restored.locator('.block[data-kind=image] img')).toBeVisible();
    await restored.reload();
    await expect(restored.locator('.block')).toHaveCount(2);
    await restored.getByRole('radio', { name: 'Lista', exact: true }).click();
    await restored.locator('.chip', { hasText: 'restauração' }).click();
    await expect(restored.getByRole('listitem')).toHaveCount(1);
    await expect(restored.getByRole('listitem')).toContainText('Restauração com anexo');
    await restored.getByRole('radio', { name: 'Canvas', exact: true }).click();
    await paste(restored, 'Item local a preservar');
    await expect(restored.locator('.block')).toHaveCount(3);
    await restoreFile(restored, bytes);
    await restored.getByRole('button', { name: 'Restaurar', exact: true }).click();
    await expect(
      restored.getByText('Restauração concluída; nenhum bloco novo.', { exact: true }),
    ).toBeVisible();
    await expect(restored.locator('.block')).toHaveCount(3);
    await expect(restored.locator('.block', { hasText: 'Item local a preservar' })).toBeVisible();
    await restoreFile(restored, bytes);
    await restored.getByRole('radio', { name: 'Substituir tudo', exact: false }).check();
    await restored.evaluate(() => {
      const original = IDBObjectStore.prototype.add;
      IDBObjectStore.prototype.add = function (value: unknown, key?: IDBValidKey) {
        if (this.name === 'assetData') throw new DOMException('full', 'QuotaExceededError');
        return key === undefined ? original.call(this, value) : original.call(this, value, key);
      };
      window.addEventListener(
        'restore-storage-for-test',
        () => {
          IDBObjectStore.prototype.add = original;
        },
        { once: true },
      );
    });
    await restored.getByRole('button', { name: 'Restaurar', exact: true }).click();
    await expect(restored.getByText('Sem espaço suficiente.', { exact: false })).toBeVisible();
    await expect(restored.locator('.block')).toHaveCount(3);
    const storedCount = await restored.evaluate(
      () =>
        new Promise<number>((resolve, reject) => {
          const open = indexedDB.open('omnory');
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const db = open.result;
            const request = db.transaction('blocks').objectStore('blocks').count();
            request.onsuccess = () => {
              resolve(request.result);
              db.close();
            };
            request.onerror = () => {
              reject(request.error);
              db.close();
            };
          };
        }),
    );
    expect(storedCount).toBe(3);
    await restored.evaluate(() => window.dispatchEvent(new Event('restore-storage-for-test')));
    await restored.getByRole('button', { name: 'Restaurar', exact: true }).click();
    await expect(restored.getByText('2 blocos restaurados', { exact: true })).toBeVisible();
    await expect(restored.locator('.block')).toHaveCount(2);
    await restored.reload();
    await expect(restored.locator('.block')).toHaveCount(2);
  } finally {
    await context.close();
  }
});
