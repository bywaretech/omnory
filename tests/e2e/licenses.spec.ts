import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { openFresh } from './helpers';

const { packages } = JSON.parse(readFileSync('apps/web/public/legal/third-party.json', 'utf8')) as {
  packages: unknown[];
};

test('licenses use compact paginated links and settings scroll inside the viewport', async ({
  page,
}) => {
  await openFresh(page);
  await page.keyboard.press('ControlOrMeta+,');
  await page.getByRole('tab', { name: 'Sobre', exact: true }).click();
  const panel = page.getByRole('tabpanel');
  const section = page.locator('.third-party');
  await expect(section.locator('article')).toHaveCount(20);
  await panel.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  expect(await panel.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await section.getByRole('button', { name: 'Próxima', exact: true }).click();
  await expect(section.getByRole('status')).toHaveText(`21–40 / ${packages.length}`);
  await section.getByRole('searchbox').fill('@codemirror/state');
  await expect(section.locator('article')).toHaveCount(1);
  await expect(section.getByRole('link', { name: 'Licença', exact: false })).toHaveAttribute(
    'href',
    /https:\/\/unpkg.com\/.*LICENSE/i,
  );
  await expect(section.locator('pre')).toHaveCount(0);
  const bounds = await page.getByRole('dialog').boundingBox();
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(900);
});
