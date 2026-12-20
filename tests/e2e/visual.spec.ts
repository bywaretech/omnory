import { existsSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { unlockPro } from './account-helpers';
import { openFresh, search, settle } from './helpers';

const installed = existsSync(
  'apps/web/public/semantic/models/Xenova/clip-vit-base-patch32/onnx/vision_model_quantized.onnx',
);

async function pasteShape(page: Page, name: string, shape: 'circle' | 'square' | 'triangle') {
  await page.evaluate(
    async ({ name, shape }) => {
      const canvas = new OffscreenCanvas(320, 320);
      const g = canvas.getContext('2d')!;
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, 320, 320);
      g.fillStyle = shape === 'circle' ? '#e11d2a' : shape === 'square' ? '#1d4ed8' : '#16a34a';
      g.beginPath();
      if (shape === 'circle') g.arc(160, 160, 110, 0, Math.PI * 2);
      else if (shape === 'square') g.rect(50, 50, 220, 220);
      else {
        g.moveTo(160, 40);
        g.lineTo(280, 270);
        g.lineTo(40, 270);
        g.closePath();
      }
      g.fill();
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      const data = new DataTransfer();
      data.items.add(new File([blob], name, { type: 'image/png' }));
      (window as unknown as { dispatchPaste: (d: DataTransfer) => void }).dispatchPaste(data);
    },
    { name, shape },
  );
  await expect(page.locator('.block[data-kind="image"]').filter({ hasText: '' })).not.toHaveCount(
    0,
  );
}

async function privacy(page: Page) {
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+,');
  await page.getByRole('tab', { name: 'Privacidade', exact: true }).click();
  return page.locator('.visual-settings');
}

test('visual search stays off and downloads nothing until the user opts in', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (r) => {
    if (new URL(r.url()).pathname.startsWith('/semantic/')) requests.push(r.url());
  });
  const errors = await openFresh(page);
  const panel = await privacy(page);
  await expect(panel.getByRole('status')).toHaveText('Desativada. Nenhum modelo foi baixado.');
  await expect(panel).toContainText('230 MB');
  await expect(panel).toContainText('Apache-2.0 e MIT');
  expect(requests).toEqual([]);
  expect(errors).toEqual([]);
});

test('opt-in visual search finds photos by their content and can be removed', async ({
  page,
  context,
}) => {
  test.skip(!installed, 'run `pnpm models:fetch --yes --only=visual` to install the local model');
  test.setTimeout(180_000);
  const external: string[] = [];
  context.on('request', (r) => {
    if (!/^(http:\/\/127\.0\.0\.1:4173|blob:|data:)/.test(r.url())) external.push(r.url());
  });
  const errors = await openFresh(page);
  await unlockPro(page);
  await pasteShape(page, 'forma-a.png', 'circle');
  await pasteShape(page, 'forma-b.png', 'square');
  await pasteShape(page, 'forma-c.png', 'triangle');
  await expect(page.locator('.block[data-kind="image"]')).toHaveCount(3);
  await settle(page);
  const panel = await privacy(page);
  await panel.getByRole('button', { name: 'Baixar modelo e ativar', exact: true }).click();
  await expect(panel.getByRole('status')).toHaveText('Ativa · 3 fotos indexadas', {
    timeout: 150_000,
  });
  await page.keyboard.press('Escape');

  await search(page, 'um círculo vermelho');
  await expect(page.locator('.search-section-head').filter({ hasText: 'Fotos' })).toBeVisible();
  const first = page
    .locator('.search-hit')
    .filter({ has: page.locator('.search-hit-thumb') })
    .first();
  await expect(first).toContainText('forma-a.png');
  await expect(first.locator('.badge[data-tone=semantic]')).toHaveText('visual');
  await page.keyboard.press('Escape');

  await search(page, 'quadrado azul');
  await expect(
    page
      .locator('.search-hit')
      .filter({ has: page.locator('.search-hit-thumb') })
      .first(),
  ).toContainText('forma-b.png');
  await page.keyboard.press('Escape');

  await page.reload();
  await expect(page.locator('.block[data-kind="image"]')).toHaveCount(3);
  const again = await privacy(page);
  await expect(again.getByRole('status')).toHaveText('Ativa · 3 fotos indexadas', {
    timeout: 60_000,
  });
  await again.getByRole('button', { name: 'Remover modelo e vetores', exact: true }).click();
  await expect(again.getByRole('status')).toHaveText('Desativada. Nenhum modelo foi baixado.');
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});
