import { expect, type Browser, type Page, test } from '@playwright/test';

export const uniqueEmail = (label: string) =>
  `${label}-${test.info().project.name}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;

export async function openSettings(page: Page, tab: 'Conta' | 'Sincronização') {
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+,');
  await page.getByRole('tab', { name: tab, exact: true }).click();
}

export async function signIn(page: Page, email: string, secondFactor?: string) {
  await openSettings(page, 'Conta');
  await page.getByRole('tab', { name: 'Criar conta', exact: true }).click();
  await page.getByRole('textbox', { name: 'Nome', exact: true }).fill('Pessoa de teste');
  await page.getByRole('textbox', { name: 'E-mail', exact: true }).fill(email);
  await page.getByRole('button', { name: 'Enviar código', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Enviamos um código' })).toBeVisible();
  const mailbox = await page.request.get(`/api/v1/dev/mailbox?email=${encodeURIComponent(email)}`);
  const { code } = (await mailbox.json()) as { code: string };
  await page.getByRole('textbox', { name: 'Código de 6 dígitos', exact: true }).fill(code);
  await page.getByRole('button', { name: 'Criar conta', exact: true }).click();
  if (secondFactor) {
    await page
      .getByRole('textbox', { name: 'Código de verificação', exact: true })
      .fill(secondFactor);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  }
  await expect(page.getByText(`Conectado como ${email}`)).toBeVisible();
}

export async function synced(page: Page) {
  await expect(page.getByRole('status').filter({ hasText: 'Sincronizado' })).toBeVisible({
    timeout: 15_000,
  });
}

export async function device(browser: Browser) {
  const context = await browser.newContext({
    locale: 'pt-BR',
    viewport: { width: 1280, height: 800 },
  });
  return { context, page: await context.newPage() };
}

export async function unlockPro(page: Page) {
  await signIn(page, uniqueEmail('pro'));
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
}
