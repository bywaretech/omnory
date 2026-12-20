import { expect, test, type Page } from '@playwright/test';
import { openFresh, pasteImage, settle } from './helpers';

async function pasteTransparentImage(page: Page) {
  await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(800, 400);
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#e12525';
    context.fillRect(0, 0, 400, 400);
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    const data = new DataTransfer();
    data.items.add(new File([blob], 'amostra.png', { type: 'image/png' }));
    window.dispatchPaste(data);
  });
  await expect(page.locator('.block[data-kind=image] img')).toBeVisible();
  await settle(page);
}

async function openImageTransform(page: Page) {
  await page.locator('.block[data-kind=image]').first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Transformar…', exact: true }).click();
  return page.getByRole('dialog', { name: 'Redimensionar e converter imagem', exact: true });
}

async function previewPixel(page: Page, fractionX: number) {
  return page
    .getByAltText('Prévia da imagem convertida', { exact: true })
    .evaluate((node, fraction) => {
      const image = node as HTMLImageElement;
      const canvas = new OffscreenCanvas(image.naturalWidth, image.naturalHeight);
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      return Array.from(
        context.getImageData(
          Math.floor(image.naturalWidth * fraction),
          Math.floor(image.naturalHeight / 2),
          1,
          1,
        ).data,
      );
    }, fractionX);
}

async function sourceHash(page: Page, blockId: string): Promise<string> {
  return page.evaluate(
    (id) =>
      new Promise<string>((resolve, reject) => {
        const open = indexedDB.open('omnory');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction(['blocks', 'assetData']);
          const block = tx.objectStore('blocks').get(id);
          block.onerror = () => {
            db.close();
            reject(block.error);
          };
          block.onsuccess = () => {
            const data = tx.objectStore('assetData').get(block.result.v.content.assetId);
            data.onerror = () => {
              db.close();
              reject(data.error);
            };
            data.onsuccess = async () => {
              db.close();
              const bytes = new Uint8Array(data.result.data);
              const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
              resolve([...hash].map((value) => value.toString(16).padStart(2, '0')).join(''));
            };
          };
        };
      }),
    blockId,
  );
}

test('image conversion produces an actual resized JPEG, preserves the original and supports undo', async ({
  page,
}) => {
  const errors = await openFresh(page);
  const workers: string[] = [];
  const external: string[] = [];
  page.on('worker', (worker) => workers.push(worker.url()));
  page.on('request', (request) => {
    if (!request.url().startsWith('http://127.0.0.1:4173') && !/^(blob:|data:)/.test(request.url()))
      external.push(request.url());
  });
  await pasteTransparentImage(page);
  const originalId = (await page.locator('.block[data-kind=image]').getAttribute('data-block-id'))!;
  const hash = await sourceHash(page, originalId);
  const dialog = await openImageTransform(page);
  await dialog.getByLabel('Largura em pixels', { exact: true }).fill('400');
  await expect(dialog.getByLabel('Altura em pixels', { exact: true })).toHaveValue('200');
  await dialog
    .getByRole('combobox', { name: 'Formato da imagem', exact: true })
    .selectOption('image/jpeg');
  await expect(dialog.getByText('JPEG remove a transparência', { exact: false })).toBeVisible();
  await expect(dialog.getByAltText('Prévia da imagem convertida')).toBeVisible();
  await expect(page.getByAltText('Prévia da imagem convertida')).toHaveJSProperty(
    'naturalWidth',
    400,
  );
  expect(await previewPixel(page, 0.75)).toEqual([255, 255, 255, 255]);
  if (process.env['SCREENSHOTS'] && test.info().project.name === 'chromium')
    await page.screenshot({ path: 'test-results/screenshots/27-converter-imagem.png' });
  await dialog.getByRole('button', { name: 'Criar nova imagem', exact: true }).click();
  await expect(page.locator('.block[data-kind=image]')).toHaveCount(2);
  await expect(
    page.getByText('Nova imagem criada; original preservado', { exact: true }),
  ).toBeVisible();
  expect(await sourceHash(page, originalId)).toBe(hash);
  await page.locator('.block[data-kind=image]').last().dblclick();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Baixar original', exact: true }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('amostra-400x200.jpg');
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  const bytes = Buffer.concat(chunks);
  expect([...bytes.subarray(0, 2)]).toEqual([0xff, 0xd8]);
  const dimensions = await page.evaluate(
    async (data) => {
      const image = await createImageBitmap(new Blob([new Uint8Array(data)]));
      try {
        return [image.width, image.height];
      } finally {
        image.close();
      }
    },
    [...bytes],
  );
  expect(dimensions).toEqual([400, 200]);
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.locator('.block[data-kind=image]')).toHaveCount(1);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(page.locator('.block[data-kind=image]')).toHaveCount(2);
  await settle(page);
  await page.reload();
  await expect(page.locator('.block[data-kind=image]')).toHaveCount(2);
  expect(workers.some((url) => url.includes('image.worker'))).toBe(true);
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});

test('PNG preserves alpha and can apply the current crop without changing the source bytes', async ({
  page,
}) => {
  await openFresh(page);
  await pasteTransparentImage(page);
  const originalId = (await page.locator('.block[data-kind=image]').getAttribute('data-block-id'))!;
  const hash = await sourceHash(page, originalId);
  await page.locator('.block[data-kind=image]').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Recortar…' }).click();
  const handle = page.locator('.crop-handle[data-corner=se]');
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x - 350, box.y - 175, { steps: 6 });
  await page.mouse.up();
  await page.getByRole('button', { name: 'Aplicar', exact: true }).click();
  const dialog = await openImageTransform(page);
  await dialog.getByLabel('Largura em pixels', { exact: true }).fill('200');
  await expect(dialog.getByAltText('Prévia da imagem convertida')).toBeVisible();
  await expect(page.getByAltText('Prévia da imagem convertida')).toHaveJSProperty(
    'naturalWidth',
    200,
  );
  expect((await previewPixel(page, 0.5))[0]).toBeGreaterThan(200);
  await dialog.getByRole('checkbox', { name: 'Usar o recorte atual', exact: true }).uncheck();
  await expect(dialog.getByAltText('Prévia da imagem convertida')).toBeVisible();
  await expect(page.getByAltText('Prévia da imagem convertida')).toHaveJSProperty(
    'naturalWidth',
    200,
  );
  await expect.poll(async () => (await previewPixel(page, 0.9))[3]).toBe(0);
  await dialog.getByRole('checkbox', { name: 'Usar o recorte atual', exact: true }).check();
  await expect(
    dialog.getByRole('button', { name: 'Criar nova imagem', exact: true }),
  ).toBeEnabled();
  await dialog.getByRole('button', { name: 'Criar nova imagem', exact: true }).click();
  await expect(page.locator('.block[data-kind=image]')).toHaveCount(2);
  expect(await sourceHash(page, originalId)).toBe(hash);
  await expect(page.locator(`[data-block-id="${originalId}"] .block-image`)).toHaveAttribute(
    'data-cropped',
    'true',
  );
  await expect(
    page.locator('.block[data-kind=image]').last().locator('.block-image'),
  ).not.toHaveAttribute('data-cropped');
});

test('a failed derivation commit preserves the original and retries in the same dialog', async ({
  page,
}) => {
  await openFresh(page);
  await pasteTransparentImage(page);
  const dialog = await openImageTransform(page);
  await dialog.getByLabel('Largura em pixels', { exact: true }).fill('400');
  await dialog
    .getByRole('combobox', { name: 'Formato da imagem', exact: true })
    .selectOption('image/jpeg');
  await expect(
    dialog.getByRole('button', { name: 'Criar nova imagem', exact: true }),
  ).toBeEnabled();
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (value: unknown, key?: IDBValidKey) {
      if (this.name === 'assetData') throw new DOMException('full', 'QuotaExceededError');
      return key === undefined ? original.call(this, value) : original.call(this, value, key);
    };
    window.addEventListener(
      'restore-image-storage-for-test',
      () => {
        IDBObjectStore.prototype.add = original;
      },
      { once: true },
    );
  });
  await dialog.getByRole('button', { name: 'Criar nova imagem', exact: true }).click();
  await expect(dialog.getByText('Sem espaço suficiente.', { exact: false })).toBeVisible();
  await expect(page.locator('.block[data-kind=image]')).toHaveCount(1);
  await page.evaluate(() => window.dispatchEvent(new Event('restore-image-storage-for-test')));
  await dialog.getByRole('button', { name: 'Criar nova imagem', exact: true }).click();
  await expect(page.locator('.block[data-kind=image]')).toHaveCount(2);
});

test('image conversion falls back locally without Worker and rejects oversized output', async ({
  page,
}) => {
  await page.addInitScript(() => Object.defineProperty(window, 'Worker', { value: undefined }));
  await openFresh(page);
  await pasteTransparentImage(page);
  const dialog = await openImageTransform(page);
  await dialog.getByLabel('Largura em pixels', { exact: true }).fill('9999');
  await expect(
    dialog.getByRole('button', { name: 'Criar nova imagem', exact: true }),
  ).toBeDisabled();
  await expect(dialog.getByText('Use dimensões inteiras', { exact: false })).toBeVisible();
  await dialog.getByLabel('Largura em pixels', { exact: true }).fill('200');
  await expect(dialog.getByAltText('Prévia da imagem convertida')).toBeVisible();
  await expect(page.getByAltText('Prévia da imagem convertida')).toHaveJSProperty(
    'naturalWidth',
    200,
  );
  await dialog.getByRole('button', { name: 'Criar nova imagem', exact: true }).click();
  await expect(page.locator('.block[data-kind=image]')).toHaveCount(2);
});

test('WebP is offered only with an encoder and produces a real WebP derivation', async ({
  page,
}) => {
  await openFresh(page);
  await pasteTransparentImage(page);
  const dialog = await openImageTransform(page);
  const select = dialog.getByRole('combobox', { name: 'Formato da imagem', exact: true });
  const available = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    return new Promise<boolean>((resolve) =>
      canvas.toBlob((blob) => resolve(blob?.type === 'image/webp'), 'image/webp'),
    );
  });
  if (!available) {
    await expect(select.getByRole('option', { name: 'WebP', exact: true })).toHaveCount(0);
    return;
  }
  await expect(select.getByRole('option', { name: 'WebP', exact: true })).toHaveCount(1);
  await select.selectOption('image/webp');
  await dialog.getByLabel('Largura em pixels', { exact: true }).fill('200');
  await expect(dialog.getByAltText('Prévia da imagem convertida')).toBeVisible();
  await expect(page.getByAltText('Prévia da imagem convertida')).toHaveJSProperty(
    'naturalWidth',
    200,
  );
  await expect.poll(async () => (await previewPixel(page, 0.9))[3]).toBe(0);
  await dialog.getByRole('button', { name: 'Criar nova imagem', exact: true }).click();
  await expect(page.locator('.block[data-kind=image]')).toHaveCount(2);
  await page.locator('.block[data-kind=image]').last().dblclick();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Baixar original', exact: true }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.webp$/);
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  const bytes = Buffer.concat(chunks);
  expect(bytes.subarray(0, 4).toString()).toBe('RIFF');
  expect(bytes.subarray(8, 12).toString()).toBe('WEBP');
});

test('image adjustments rotate and mirror a derived image without changing the original', async ({
  page,
}) => {
  await openFresh(page);
  await pasteTransparentImage(page);
  const originalId = (await page.locator('.block[data-kind=image]').getAttribute('data-block-id'))!;
  const hash = await sourceHash(page, originalId);
  const dialog = await openImageTransform(page);
  if (test.info().project.name === 'firefox') {
    await expect(dialog.getByRole('combobox', { name: 'Rotação', exact: true })).toBeDisabled();
    await expect(
      dialog.getByText('Estes ajustes estão temporariamente indisponíveis no Firefox.', {
        exact: false,
      }),
    ).toBeVisible();
    return;
  }
  await dialog.getByRole('combobox', { name: 'Rotação', exact: true }).selectOption('90');
  await expect(dialog.getByLabel('Largura em pixels', { exact: true })).toHaveValue('400');
  await expect(dialog.getByLabel('Altura em pixels', { exact: true })).toHaveValue('800');
  await dialog.getByRole('checkbox', { name: 'Espelhar horizontal' }).check();
  await dialog.getByRole('slider', { name: 'Preto e branco', exact: true }).fill('100');
  await expect(dialog.getByAltText('Prévia da imagem convertida')).toHaveJSProperty(
    'naturalWidth',
    400,
  );
  await expect(dialog.getByAltText('Prévia da imagem convertida')).toHaveJSProperty(
    'naturalHeight',
    800,
  );
  const grayscale = await dialog.getByAltText('Prévia da imagem convertida').evaluate((node) => {
    const image = node as HTMLImageElement;
    const canvas = new OffscreenCanvas(image.naturalWidth, image.naturalHeight);
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, image.naturalWidth, image.naturalHeight).data;
    for (let i = 0; i < pixels.length; i += 4)
      if (pixels[i + 3]! > 250) return [pixels[i], pixels[i + 1], pixels[i + 2]];
    return [];
  });
  expect(grayscale.length).toBe(3);
  expect(grayscale[0]).toBe(grayscale[1]);
  expect(grayscale[1]).toBe(grayscale[2]);
  await dialog.getByRole('button', { name: 'Criar nova imagem', exact: true }).click();
  await expect(page.locator('.block[data-kind=image]')).toHaveCount(2);
  expect(await sourceHash(page, originalId)).toBe(hash);
});

test('studio explains a missing image file', async ({ page }) => {
  await openFresh(page);
  await pasteImage(page, ['Olá estúdio']);
  const block = page.locator('.block[data-kind="image"]');
  await expect(block.locator('img').first()).toBeVisible();
  await page.waitForTimeout(800);
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open('omnory');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    const tx = db.transaction('assetData', 'readwrite');
    tx.objectStore('assetData').clear();
    await new Promise((r) => (tx.oncomplete = r));
    db.close();
  });
  await page.reload();
  await expect(block.locator('.image-missing')).toBeVisible();
  await block.click();
  await page.locator('.canvas-img-toolbar').getByTitle('Destaque').click();
  await expect(page.locator('.img-studio-missing')).toBeVisible();
  await expect(page.locator('.img-studio-missing')).toContainText('Imagem indisponível');
});

test('Image Studio shows a cropped image at its cropped proportions', async ({ page }) => {
  await openFresh(page);
  await pasteImage(page, ['Recorte', 'linha 2', 'linha 3', 'linha 4']);
  const block = page.locator('.block[data-kind="image"]');
  await expect(block.locator('img').first()).toBeVisible();
  await page.waitForTimeout(800);
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((res, rej) => {
      const r = indexedDB.open('omnory');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    const tx = db.transaction('blocks', 'readwrite');
    const store = tx.objectStore('blocks');
    const all = await new Promise<{ v: { content: { kind: string; crop?: unknown } } }[]>((res) => {
      const q = store.getAll();
      q.onsuccess = () => res(q.result);
    });
    for (const rec of all)
      if (rec.v.content.kind === 'image') {
        rec.v.content.crop = { x: 0.05, y: 0.1, w: 0.5, h: 0.6 };
        store.put(rec);
      }
    await new Promise((r) => (tx.oncomplete = r));
    db.close();
  });
  await page.reload();
  await expect(block.locator('img').first()).toBeVisible();
  await block.click();
  await page.locator('.canvas-img-toolbar').getByTitle('Destaque').click();
  await page.waitForTimeout(800);
  const box = (await page.locator('.img-studio-canvas').boundingBox())!;
  expect(box.width).toBeGreaterThan(200);
  expect(Math.abs(box.width / box.height - (900 * 0.5) / (360 * 0.6))).toBeLessThan(0.05);
  await expect(page.locator('.img-studio-canvas > img')).toBeVisible();
  await page.locator('.img-zoom-controls button').last().click();
  const zoomed = (await page.locator('.img-zoom-box').boundingBox())!;
  expect(zoomed.width).toBeGreaterThan(box.width * 1.1);
});
