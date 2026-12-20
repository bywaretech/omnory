import { expect, test } from '@playwright/test';
import { totpAt, totpStep } from '../../apps/api/src/core/totp.ts';
import { device, openSettings, signIn, synced, uniqueEmail } from './account-helpers';
import { openFresh, paste } from './helpers';

test('two-step verification is enabled with an authenticator and recovery codes work once at sign-in', async ({
  page,
}) => {
  const email = uniqueEmail('mfa');
  await openFresh(page);
  await signIn(page, email);
  await expect(page.getByTestId('mfa-status')).toContainText('Desativada');
  await page
    .getByRole('button', { name: 'Ativar verificação em duas etapas', exact: true })
    .click();
  const secret = (await page.getByTestId('mfa-secret').innerText()).replace(/\s/g, '');
  expect(secret).toMatch(/^[A-Z2-7]{32}$/);
  await expect(page.getByRole('link', { name: 'Abrir no app autenticador' })).toHaveAttribute(
    'href',
    /^otpauth:\/\/totp\//,
  );
  await page
    .getByRole('textbox', { name: 'Código do autenticador', exact: true })
    .fill(totpAt(secret, totpStep(Date.now())));
  await page.getByRole('button', { name: 'Confirmar e ativar', exact: true }).click();
  const codes = page.getByTestId('mfa-recovery-codes').locator('code');
  await expect(codes).toHaveCount(10);
  const recovery = await codes.first().innerText();
  await page.getByRole('button', { name: 'Guardei os códigos', exact: true }).click();
  await expect(page.getByTestId('mfa-status')).toContainText('Ativada · 10 códigos');

  await page.getByRole('button', { name: 'Sair', exact: true }).click();
  await page.getByRole('textbox', { name: 'E-mail', exact: true }).fill(email);
  await page.getByRole('button', { name: 'Enviar código', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Se existir uma conta' })).toBeVisible();
  const mailbox = await page.request.get(`/api/v1/dev/mailbox?email=${encodeURIComponent(email)}`);
  await page
    .getByRole('textbox', { name: 'Código de 6 dígitos', exact: true })
    .fill(((await mailbox.json()) as { code: string }).code);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await page.getByRole('textbox', { name: 'Código de verificação', exact: true }).fill('AAAA-AAAA');
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Código de verificação inválido');
  await page.getByRole('textbox', { name: 'Código de verificação', exact: true }).fill(recovery);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page.getByText(`Conectado como ${email}`)).toBeVisible();
  await expect(page.getByTestId('mfa-status')).toContainText('Ativada · 9 códigos');
  await expect(page.getByRole('link', { name: 'Política de Privacidade' })).toHaveAttribute(
    'href',
    '/legal/privacidade.html',
  );
});

test('a recovery code restores a space on a new device and rotating the key cuts off the others', async ({
  browser,
}) => {
  const email = uniqueEmail('recovery');
  const a = await device(browser);
  const c = await device(browser);
  await openFresh(a.page);
  await paste(a.page, 'Plano guardado só neste aparelho');
  await signIn(a.page, email);
  await openSettings(a.page, 'Sincronização');
  await a.page.getByRole('button', { name: 'Ativar sincronização neste dispositivo' }).click();
  await synced(a.page);
  await a.page.getByRole('button', { name: 'Mostrar código de recuperação', exact: true }).click();
  const recovery = (await a.page.getByTestId('sync-recovery-code').innerText()).trim();
  expect(recovery).toMatch(/^omnory-recovery:/);

  await openFresh(c.page);
  await signIn(c.page, email);
  await openSettings(c.page, 'Sincronização');
  await c.page.getByRole('textbox', { name: 'Entrar com um código de pareamento' }).fill(recovery);
  await c.page.getByRole('button', { name: 'Conectar a este espaço' }).click();
  await synced(c.page);
  await c.page.keyboard.press('Escape');
  await expect(c.page.locator('.block')).toContainText('Plano guardado só neste aparelho');

  await a.page
    .getByRole('button', { name: 'Trocar a chave e desconectar os outros', exact: true })
    .click();
  await a.page.getByRole('button', { name: 'Confirmar troca de chave', exact: true }).click();
  await expect(a.page.getByText('Chave trocada')).toBeVisible({ timeout: 15_000 });
  await synced(a.page);
  await a.page.getByRole('button', { name: 'Mostrar código de recuperação', exact: true }).click();
  expect((await a.page.getByTestId('sync-recovery-code').innerText()).trim()).not.toBe(recovery);

  await openSettings(c.page, 'Sincronização');
  await c.page.getByRole('button', { name: 'Sincronizar agora' }).click();
  await expect(
    c.page.getByRole('status').filter({ hasText: 'Sessão expirada ou sem acesso' }),
  ).toBeVisible({
    timeout: 15_000,
  });
  await c.page.keyboard.press('Escape');
  await expect(c.page.locator('.block')).toContainText('Plano guardado só neste aparelho');
  await a.context.close();
  await c.context.close();
});

test('account creation is reused and the cloud preference survives reload without removing local data', async ({
  page,
  browser,
}) => {
  const email = uniqueEmail('cloud-preference');
  await openFresh(page);
  await paste(page, 'Meu espaço permanece local');
  await signIn(page, email);
  const cloud = page.getByRole('checkbox', {
    name: 'Salvar os dados deste espaço na nuvem',
    exact: true,
  });
  await expect(cloud).not.toBeChecked();
  await cloud.check();
  await expect(page.getByText('Nuvem ativada.', { exact: false })).toBeVisible();
  await expect(cloud).toBeChecked();
  await openSettings(page, 'Sincronização');
  await synced(page);
  const code = await (async () => {
    await page.getByRole('button', { name: 'Mostrar código de recuperação', exact: true }).click();
    return page.getByTestId('sync-recovery-code').innerText();
  })();
  expect(code).toMatch(/^omnory-recovery:/);
  await openSettings(page, 'Conta');
  await cloud.uncheck();
  await expect(cloud).not.toBeChecked();
  await expect(page.getByText('Sincronização pausada por você', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.locator('.workspace')).toBeVisible();
  await openSettings(page, 'Conta');
  await expect(cloud).not.toBeChecked();
  await expect(page.getByText('Sincronização pausada por você', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.block', { hasText: 'Meu espaço permanece local' })).toBeVisible();
  const context = await browser.newContext({
    locale: 'pt-BR',
    viewport: { width: 1440, height: 900 },
  });
  try {
    const other = await context.newPage();
    await openFresh(other);
    await signIn(other, email);
    await expect(
      other.getByText('Sua conta já tem espaços na nuvem.', { exact: false }),
    ).toBeVisible();
    await expect(
      other.getByRole('checkbox', { name: 'Salvar os dados deste espaço na nuvem', exact: true }),
    ).not.toBeChecked();
  } finally {
    await context.close();
  }
  await openSettings(page, 'Conta');
  await cloud.check();
  await expect(page.getByText('Nuvem ativada.', { exact: false })).toBeVisible();
  await expect(cloud).toBeChecked();
});
