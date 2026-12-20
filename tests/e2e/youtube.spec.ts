import { expect, test } from '@playwright/test';
import { openFresh, paste, settle } from './helpers';

test('YouTube plays inside the card only after a click and link-only mode persists with undo', async ({
  page,
}) => {
  const external: string[] = [];
  await page.route('https://www.youtube-nocookie.com/**', async (route) => {
    external.push(route.request().url());
    await route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><title>Test player</title><p>Embedded player loaded</p>',
    });
  });
  const problems = await openFresh(page);
  await paste(page, 'https://www.youtube.com/watch?v=M7lc1UVf-VE&t=92');
  const card = page.locator('.block[data-kind=link]');
  await expect(card.getByRole('button', { name: 'Reproduzir aqui', exact: true })).toBeVisible();
  expect(external).toEqual([]);
  await expect(card.locator('iframe')).toHaveCount(0);
  await card.getByRole('button', { name: 'Reproduzir aqui', exact: true }).click();
  await expect(card.locator('iframe')).toHaveAttribute(
    'src',
    /^https:\/\/www\.youtube-nocookie\.com\/embed\/M7lc1UVf-VE\?/,
  );
  await expect(card.frameLocator('iframe').getByText('Embedded player loaded')).toBeVisible();
  expect(new URL(external[0]!).searchParams.get('start')).toBe('92');
  await card.getByRole('button', { name: 'Mostrar só o link', exact: true }).click();
  await expect(card.locator('iframe')).toHaveCount(0);
  await expect(card.getByRole('button', { name: 'Reproduzir aqui', exact: true })).toHaveCount(0);
  await settle(page);
  await page.reload();
  await expect(
    card.getByRole('button', { name: 'Mostrar vídeo no app', exact: true }),
  ).toBeVisible();
  await card.getByRole('button', { name: 'Mostrar vídeo no app', exact: true }).click();
  await expect(card.getByRole('button', { name: 'Reproduzir aqui', exact: true })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(card.getByRole('button', { name: 'Reproduzir aqui', exact: true })).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('untrusted lookalike links never create a player', async ({ page }) => {
  await openFresh(page);
  await paste(page, 'https://youtube.com.evil.example/watch?v=M7lc1UVf-VE');
  await expect(page.locator('.block[data-kind=link]')).toBeVisible();
  await expect(page.locator('iframe')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Reproduzir aqui', exact: true })).toHaveCount(0);
});

test('a narrow card opens the YouTube player inside an expanded app dialog', async ({ page }) => {
  await openFresh(page);
  await paste(page, 'https://youtu.be/M7lc1UVf-VE');
  const card = page.locator('.block[data-kind=link]');
  await expect(card.getByRole('button', { name: 'Reproduzir aqui', exact: true })).toBeVisible();
  await card.evaluate((element) => {
    (element as HTMLElement).style.width = '180px';
  });
  await expect
    .poll(() => card.locator('.youtube-player').evaluate((element) => element.clientWidth))
    .toBeLessThan(200);
  await card.getByRole('button', { name: 'Reproduzir aqui', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Link', exact: true })).toBeVisible();
  await expect(
    page.getByRole('dialog').getByRole('button', { name: 'Reproduzir aqui', exact: true }),
  ).toBeVisible();
});
