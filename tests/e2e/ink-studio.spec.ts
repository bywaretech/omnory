import { expect, test } from '@playwright/test';
import { openFresh } from './helpers';

test('drawing on canvas and inside InkStudio tracks pointer coordinates accurately', async ({
  page,
}) => {
  await openFresh(page);

  // Switch to pen tool on the canvas and draw a stroke
  await page.getByRole('button', { name: 'Desenho livre' }).click();
  await page.mouse.move(320, 260);
  await page.mouse.down();
  await page.mouse.move(480, 260, { steps: 10 });
  await page.mouse.move(480, 380, { steps: 10 });
  await page.mouse.up();

  const inkBlock = page.locator('.block[data-kind="ink"]');
  await expect(inkBlock).toHaveCount(1);

  // Switch back to select tool and open InkStudio
  await page.getByRole('button', { name: 'Selecionar', exact: true }).click();
  await inkBlock.dblclick();

  const svg = page.locator('.ink-studio-svg');
  await expect(svg).toBeVisible();
  // Wait for dialog open transition to settle before measuring coordinates
  await page.waitForTimeout(250);
  const box = (await svg.boundingBox())!;
  expect(box.width).toBeGreaterThan(300);
  expect(box.height).toBeGreaterThan(200);

  // Draw a stroke in the upper-left quadrant and verify its rendered screen box matches the mouse
  const x1 = Math.round(box.x + box.width * 0.18);
  const y1 = Math.round(box.y + box.height * 0.28);
  const x2 = Math.round(box.x + box.width * 0.78);
  const y2 = Math.round(box.y + box.height * 0.68);

  await page.mouse.move(x1, y1);
  await page.mouse.down();
  await page.mouse.move(x2, y2, { steps: 16 });
  await page.mouse.up();

  // The second committed path (index 1) should sit right between (x1, y1) and (x2, y2)
  const paths = svg.locator('path[data-color]');
  await expect(paths).toHaveCount(2);
  const strokeBox = (await paths.nth(1).boundingBox())!;
  expect(Math.abs(strokeBox.x - x1)).toBeLessThan(6);
  expect(Math.abs(strokeBox.y - y1)).toBeLessThan(6);
  expect(Math.abs(strokeBox.x + strokeBox.width - x2)).toBeLessThan(6);
  expect(Math.abs(strokeBox.y + strokeBox.height - y2)).toBeLessThan(6);
});
