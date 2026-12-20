import { expect, test } from '@playwright/test';
import { openFresh, paste, pasteImage, search, settle, pasteFile, makePdf } from './helpers';

test.use({ serviceWorkers: 'allow' });

test('installed PWA reopens, performs OCR and reads new PDFs entirely offline', async ({
  page,
  context,
}) => {
  await openFresh(page);
  await paste(page, 'Nota salva antes de desconectar');
  await settle(page);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((resolve) =>
        navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), {
          once: true,
        }),
      );
    }
  });
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('.block')).toContainText('Nota salva antes de desconectar');
  await pasteImage(page, ['Fatura 4821']);
  await expect(async () => {
    await page.keyboard.press('Escape');
    await search(page, '4821');
    await expect(page.locator('.search-hit').first()).toContainText('via OCR', { timeout: 1000 });
  }).toPass({ timeout: 45000 });
  await page.keyboard.press('Escape');
  await pasteFile(page, 'offline.pdf', 'application/pdf', makePdf(['Leitura PDF sem rede.']));
  await page.getByRole('button', { name: 'Ler PDF', exact: true }).click();
  const reader = page.getByRole('dialog', { name: 'offline.pdf', exact: true });
  await expect(reader.locator('.pdf-text-layer')).toContainText('Leitura PDF sem rede.');
});
