import { expect, test } from '@playwright/test';
import { openFresh, settle } from './helpers';

test.use({ locale: 'en-US' });

test('English app library, templates, fields and calculator remain usable after reload', async ({
  page,
}) => {
  const errors = await openFresh(page);
  await page.getByRole('button', { name: 'Miniapps', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'What shall we create?' })).toBeVisible();
  await page.getByRole('button', { name: 'Files', exact: true }).click();
  await expect(page.locator('.miniapp-tile')).toHaveCount(2);
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await page
    .locator('.miniapp-tile')
    .filter({ has: page.getByText('Create my app', { exact: true }) })
    .click();
  await page.getByRole('button', { name: /Price with margin/ }).click();
  await expect(page.getByLabel('App name', { exact: true })).toHaveValue('Price with margin');
  await page.getByRole('button', { name: 'Create app on board', exact: true }).click();
  await page.getByLabel('Cost', { exact: true }).fill('100');
  await page.getByLabel('Margin (%)', { exact: true }).fill('25');
  await expect(page.locator('.miniapp-result')).toHaveText('125');
  await page.getByRole('button', { name: 'Done', exact: true }).last().click();
  await settle(page);
  await page.reload();
  await page.getByRole('button', { name: 'Open app ↗', exact: true }).click();
  await expect(page.getByLabel('Cost', { exact: true })).toHaveValue('100');
  await expect(page.locator('.miniapp-result')).toHaveText('125');
  expect(errors).toEqual([]);
});

test('English spreadsheet labels, errors and numbers are localized', async ({ page }) => {
  await openFresh(page);
  await page.getByRole('button', { name: 'Miniapps', exact: true }).click();
  await page
    .locator('.miniapp-tile')
    .filter({ has: page.getByText('Sheets', { exact: true }) })
    .click();
  await page.getByLabel('Cell A1', { exact: true }).fill('=1/0');
  await page.getByLabel('Cell B1', { exact: true }).focus();
  await expect(page.getByLabel('Cell A1', { exact: true })).toHaveValue('#ERROR');
  await expect(page.getByRole('button', { name: 'Add row', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.miniapp-preview')).toContainText('#ERROR');
  await page.keyboard.press('ControlOrMeta+,');
  await page.locator('#panel-general select').first().selectOption('pt-BR');
  await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR');
  await page.keyboard.press('Escape');
  await expect(page.locator('.miniapp-preview')).toContainText('#ERRO');
  await page.getByRole('button', { name: 'Abrir aplicativo ↗', exact: true }).click();
  await page.getByLabel('Célula B1', { exact: true }).focus();
  await expect(page.getByLabel('Célula A1', { exact: true })).toHaveValue('#ERRO');
  await page.getByLabel('Célula A1', { exact: true }).focus();
  await expect(page.getByLabel('Célula A1', { exact: true })).toHaveValue('=1/0');
});
