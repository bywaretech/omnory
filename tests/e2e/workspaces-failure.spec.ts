import { expect, test } from '@playwright/test';
import { openFresh, paste, settle } from './helpers';

test('a failed local save prevents workspace switching and retries without losing the draft', async ({
  page,
}) => {
  await openFresh(page);
  await paste(page, 'Original a preservar');
  await settle(page);
  await page.getByRole('button', { name: 'Trocar workspace', exact: true }).click();
  await page.getByRole('textbox', { name: 'Nome do novo workspace', exact: true }).fill('Trabalho');
  await page.getByRole('button', { name: 'Criar workspace', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Trocar workspace', exact: true })).toContainText(
    'Trabalho',
  );
  await page.getByRole('button', { name: 'Trocar workspace', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Workspaces', exact: true })
    .getByRole('button', { name: 'Meu espaço', exact: true })
    .click();
  await expect(page.locator('.block')).toContainText('Original a preservar');
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value: unknown, key?: IDBValidKey) {
      if (this.name === 'blocks') throw new DOMException('full', 'QuotaExceededError');
      return key === undefined ? original.call(this, value) : original.call(this, value, key);
    };
    window.addEventListener(
      'restore-space-storage',
      () => {
        IDBObjectStore.prototype.put = original;
      },
      { once: true },
    );
  });
  await paste(page, 'Rascunho ainda não gravado');
  await expect(page.locator('.save-status')).toHaveAttribute('data-phase', 'error');
  await page.getByRole('button', { name: 'Trocar workspace', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Workspaces', exact: true });
  await dialog.getByRole('button', { name: 'Trabalho', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('Não foi possível trocar de espaço');
  await expect(page.getByRole('button', { name: 'Trocar workspace', exact: true })).toContainText(
    'Meu espaço',
  );
  await page.evaluate(() => window.dispatchEvent(new Event('restore-space-storage')));
  await dialog.getByRole('button', { name: 'Trabalho', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Trocar workspace', exact: true })).toContainText(
    'Trabalho',
  );
  await page.getByRole('button', { name: 'Trocar workspace', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Workspaces', exact: true })
    .getByRole('button', { name: 'Meu espaço', exact: true })
    .click();
  await expect(page.locator('.block')).toHaveCount(2);
  await expect(page.locator('.block', { hasText: 'Rascunho ainda não gravado' })).toBeVisible();
});
