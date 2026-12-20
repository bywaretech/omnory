import { expect, test } from '@playwright/test';
import { openFresh, paste } from './helpers';

test('list view offers the same actions without coordinates', async ({ page }) => {
  await openFresh(page);
  await paste(page, 'Primeiro item');
  await paste(page, 'Segundo item');
  await page.getByRole('radio', { name: 'Lista' }).click();
  const rows = page.getByRole('listitem');
  await expect(rows).toHaveCount(2);
  await rows.first().focus();
  await page.keyboard.press('ArrowDown');
  await expect(rows.nth(1)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.focus-editor[open]')).toBeVisible();
});

test('reduced motion cuts camera travel', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openFresh(page);
  await paste(page, 'Alvo distante');
  for (let i = 0; i < 6; i++) await page.mouse.wheel(1200, 0);
  await page.keyboard.press('ControlOrMeta+0');
  await expect(page.locator('.block')).toBeInViewport({ timeout: 150 });
});

test('Tab cycles through blocks and Enter edits', async ({ page }) => {
  await openFresh(page);
  await paste(page, 'Bloco A');
  await paste(page, 'Bloco B');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Tab');
  await expect(page.locator('.block[data-selected]')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(page.locator('.ProseMirror')).toBeFocused();
});

test('camera travel is interrupted when a pointer gesture begins', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await openFresh(page);
  await paste(page, 'Destino da câmera');
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, 1200);
  await page.keyboard.press('ControlOrMeta+0');
  await expect(page.locator('.canvas-world')).toHaveClass(/is-moving/);
  await page.mouse.move(250, 200);
  await page.mouse.down();
  const stopped = await page
    .locator('.canvas-world')
    .evaluate((node) => (node as HTMLElement).style.transform);
  await page.evaluate(async () => {
    for (let i = 0; i < 3; i++)
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  });
  expect(
    await page.locator('.canvas-world').evaluate((node) => (node as HTMLElement).style.transform),
  ).toBe(stopped);
  await page.keyboard.press('Escape');
  await page.mouse.up();
});
