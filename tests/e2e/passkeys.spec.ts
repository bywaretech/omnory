import { expect, test } from '@playwright/test';
import { openSettings, signIn, uniqueEmail } from './account-helpers';

test('a passkey is added in account settings and signs in without an email code', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'virtual authenticators are a Chromium DevTools feature');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined });
  });
  await page.goto('http://localhost:4173/');
  await expect(page.locator('.empty-card')).toBeVisible();
  const email = uniqueEmail('passkey');
  await signIn(page, email);

  const section = page.locator('section[aria-labelledby="account-passkeys-title"]');
  await expect(section).toContainText('Nenhuma passkey cadastrada.');
  await section.getByRole('button', { name: 'Adicionar passkey', exact: true }).click();
  await expect(page.getByText('Passkey adicionada.')).toBeVisible();
  await expect(section.getByTestId('account-passkeys').locator('li')).toHaveCount(1);

  await page.getByRole('button', { name: 'Sair', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Enviar código', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Entrar com passkey', exact: true }).click();
  await expect(page.getByText(`Conectado como ${email}`)).toBeVisible();
  await openSettings(page, 'Conta');
  await expect(section.getByTestId('account-passkeys')).toContainText('Último uso');

  await section.getByRole('button', { name: /^Remover:/ }).click();
  await section.getByRole('button', { name: /^Remover:/ }).click();
  await expect(page.getByText('Passkey removida.')).toBeVisible();
  await expect(section).toContainText('Nenhuma passkey cadastrada.');
});
