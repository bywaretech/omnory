import { unlockPro } from './account-helpers';
import { existsSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { openFresh, paste, search, settle } from './helpers';

const installed = existsSync(
  'apps/web/public/semantic/models/Xenova/paraphrase-multilingual-MiniLM-L12-v2/onnx/model_quantized.onnx',
);

async function privacy(page: Page) {
  await page.keyboard.press('ControlOrMeta+,');
  await page.getByRole('tab', { name: 'Privacidade', exact: true }).click();
  return page.locator('.semantic-settings');
}

test('semantic search stays off and downloads nothing until the user opts in', async ({ page }) => {
  const semantic: string[] = [];
  page.on('request', (r) => {
    if (new URL(r.url()).pathname.startsWith('/semantic/')) semantic.push(r.url());
  });
  const errors = await openFresh(page);
  await paste(page, 'Receita de bolo de chocolate com cobertura');
  await settle(page);
  const panel = await privacy(page);
  await expect(panel.getByRole('status')).toHaveText('Desativada. Nenhum modelo foi baixado.');
  await expect(panel).toContainText('Apache-2.0');
  await expect(panel).toContainText('165 MB');
  await page.keyboard.press('Escape');
  await search(page, 'sobremesa doce');
  await expect(page.locator('.semantic-head')).toHaveCount(0);
  expect(semantic).toEqual([]);
  expect(errors).toEqual([]);
});

test('opt-in semantic search finds related notes locally, labels them and can be removed', async ({
  page,
  context,
}) => {
  test.skip(!installed, 'run `pnpm models:fetch --yes` to install the local model');
  test.setTimeout(180_000);
  const external: string[] = [];
  context.on('request', (r) => {
    const url = r.url();
    if (!/^(http:\/\/127\.0\.0\.1:4173|blob:|data:)/.test(url)) external.push(url);
  });
  const errors = await openFresh(page);
  await unlockPro(page);
  for (const text of [
    'Receita de bolo de chocolate com cobertura de brigadeiro',
    'Relatório financeiro do terceiro trimestre com receitas e despesas',
    'Checklist da viagem para a praia: protetor solar, toalha e chinelo',
  ])
    await paste(page, text);
  await settle(page);
  const panel = await privacy(page);
  await panel.getByRole('button', { name: 'Baixar modelo e ativar', exact: true }).click();
  await expect(panel.getByRole('status')).toHaveText(/Ativa · 3 itens com vetores/, {
    timeout: 150_000,
  });
  await page.keyboard.press('Escape');

  await search(page, 'sobremesa doce');
  const head = page.locator('.semantic-head');
  await expect(head).toContainText('Relacionados por significado');
  const first = page.locator('.search-hit').first();
  await expect(first).toContainText('bolo de chocolate');
  await expect(first.locator('.badge[data-tone=semantic]')).toHaveText('semântico');
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('option', { selected: true })).toContainText('bolo de chocolate');
  await page.keyboard.press('Escape');

  await search(page, 'chocolate');
  await expect(page.locator('.search-hit').first()).toContainText('bolo de chocolate');
  await expect(page.locator('.search-hit').first().locator('[data-tone=semantic]')).toHaveCount(0);
  await expect(
    page.locator('.search-hit', { hasText: 'bolo de chocolate' }),
    'a literal match is never duplicated as a semantic suggestion',
  ).toHaveCount(1);
  await page.keyboard.press('Escape');

  const again = await privacy(page);
  await again.getByRole('button', { name: 'Remover modelo e vetores', exact: true }).click();
  await expect(again.getByRole('status')).toHaveText('Desativada. Nenhum modelo foi baixado.');
  expect(await page.evaluate(() => caches.has('semantic-assets-v1'))).toBe(false);
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});
