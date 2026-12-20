import { expect, test } from '@playwright/test';
import { openFresh } from './helpers';
import { openSettings, uniqueEmail } from './account-helpers';

test('account entry has accessible sign-in and signup tabs and preserves entered details', async ({
  page,
}) => {
  const problems = await openFresh(page);
  await openSettings(page, 'Conta');
  const signin = page.getByRole('tab', { name: 'Entrar', exact: true });
  const signup = page.getByRole('tab', { name: 'Criar conta', exact: true });
  await expect(signin).toHaveAttribute('aria-selected', 'true');
  await expect(
    page.getByRole('heading', { name: 'Bem-vindo de volta', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Quero criar minha conta' })).toHaveCount(0);
  await page.getByRole('textbox', { name: 'E-mail', exact: true }).fill('ana@example.com');
  await signin.focus();
  await page.keyboard.press('ArrowRight');
  await expect(signup).toBeFocused();
  await expect(signup).toHaveAttribute('aria-selected', 'true');
  await expect(
    page.getByRole('heading', { name: 'Crie sua conta gratuita', exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel('Foto de perfil (opcional)')).toHaveCount(0);
  const avatar = page.locator('.signup-avatar .avatar svg');
  await expect(avatar).toBeVisible();
  const before = await avatar.innerHTML();
  await page.getByRole('button', { name: 'Sortear outro avatar', exact: true }).click();
  await expect.poll(() => avatar.innerHTML()).not.toBe(before);
  await expect(page.getByRole('textbox', { name: 'E-mail', exact: true })).toHaveValue(
    'ana@example.com',
  );
  await page.getByRole('textbox', { name: 'Nome', exact: true }).fill('Ana Silva');
  await signin.click();
  await expect(page.getByRole('textbox', { name: 'Nome', exact: true })).toHaveCount(0);
  await signup.click();
  await expect(page.getByRole('textbox', { name: 'Nome', exact: true })).toHaveValue('Ana Silva');
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    for (const width of [320, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 960 });
      const panel = page.locator('.account-access');
      expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    }
    await page.setViewportSize({ width: 1000, height: 900 });
    await page.screenshot({
      path: test.info().outputPath(`signup-${colorScheme}.png`),
      animations: 'disabled',
    });
  }
  expect(problems).toEqual([]);
});

test('signing in with an unregistered address reveals nothing, sends no code and offers to create the account', async ({
  page,
}) => {
  const problems = await openFresh(page);
  await openSettings(page, 'Conta');
  const email = uniqueEmail('fantasma');
  await page.getByRole('textbox', { name: 'E-mail', exact: true }).fill(email);
  await page.getByRole('button', { name: 'Enviar código', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Se existir uma conta' })).toBeVisible();
  const mailbox = await page.request.get(`/api/v1/dev/mailbox?email=${encodeURIComponent(email)}`);
  expect(mailbox.status()).toBe(404);
  await page.getByRole('textbox', { name: 'Código de 6 dígitos', exact: true }).fill('123456');
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByRole('button', { name: 'Ainda não tenho conta', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Crie sua conta gratuita', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'E-mail', exact: true })).toHaveValue(email);
  expect(problems.filter((p) => !/40[0-9]|42[0-9]/.test(p))).toEqual([]);
});
