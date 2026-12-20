import { expect, test, type Page } from '@playwright/test';
import { signIn, uniqueEmail } from './account-helpers';
import { openFresh } from './helpers';

async function openPlans(page: Page) {
  await page.keyboard.press('ControlOrMeta+Shift+k');
  await page.getByRole('option', { name: 'Planos e benefícios' }).click();
  return page.getByRole('dialog', { name: 'Planos e benefícios' });
}

test('local users get every on-device feature without an account', async ({ page }) => {
  const problems = await openFresh(page);
  const plans = await openPlans(page);
  await expect(plans.locator('.plans-current')).toContainText('Local');
  const local = plans.locator('td[data-label="Local"]');
  await expect(local.locator('.plans-no')).toHaveCount(2);
  await plans.getByRole('button', { name: /Layouts do Organizador/ }).click();
  await expect(plans.locator('.plans-demo h4')).toHaveText('Layouts do Organizador');
  await expect(plans.locator('.fd-stage[data-demo=organizer]')).toBeVisible();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Miniaplicativos' }).click();
  await expect(page.locator('.tier-badge')).toHaveCount(0);
  await page.locator('.miniapp-tile').first().click();
  await expect(page.getByRole('dialog', { name: 'Planos e benefícios' })).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('a new account shows the free cloud plan without any trial', async ({ page }) => {
  await openFresh(page);
  await signIn(page, uniqueEmail('plans'));
  await page.keyboard.press('Escape');
  const plans = await openPlans(page);
  await expect(plans.locator('.plans-current')).toContainText('Conta grátis');
  await expect(plans.locator('.plans-trial')).toHaveCount(0);
});
