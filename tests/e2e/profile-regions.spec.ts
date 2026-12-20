import { expect, test } from '@playwright/test';
import { openFresh } from './helpers';
import { openSettings, uniqueEmail } from './account-helpers';

const photo = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXwAAAABJRU5ErkJggg==',
  'base64',
);

test('create, edit and persist a profile; configure country rules with searchable lists', async ({
  page,
}) => {
  const email = uniqueEmail('profile');
  let policy = { loginCountries: [] as string[], backupCountries: [] as string[] };
  await page.route('**/api/v1/account/access', async (route) => {
    if (route.request().method() === 'PUT') policy = route.request().postDataJSON();
    await route.fulfill({
      json: { ...policy, available: true, currentCountry: 'BR', countries: ['BR', 'US', 'PT'] },
    });
  });
  await openFresh(page);
  await openSettings(page, 'Conta');
  await page.getByRole('tab', { name: 'Criar conta', exact: true }).click();
  await page.getByRole('textbox', { name: 'Nome', exact: true }).fill('Ana Silva');
  await page.getByRole('button', { name: 'Sortear outro avatar', exact: true }).click();
  await page.getByRole('textbox', { name: 'E-mail', exact: true }).fill(email);
  await page.getByRole('button', { name: 'Enviar código', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Enviamos um código' })).toBeVisible();
  const mailbox = await page.request.get(`/api/v1/dev/mailbox?email=${encodeURIComponent(email)}`);
  await page
    .getByRole('textbox', { name: 'Código de 6 dígitos', exact: true })
    .fill((await mailbox.json()).code);
  await page.getByRole('button', { name: 'Criar conta', exact: true }).click();
  await expect(page.getByText(`Conectado como ${email}`)).toBeVisible();
  await expect(page.locator('.account-identity strong')).toHaveText('Ana Silva');
  await expect(page.locator('.account-avatar-small svg')).toBeVisible();
  await page.getByRole('radio', { name: 'Prisma', exact: true }).check();
  await page.getByRole('radio', { name: 'Noite', exact: true }).check();
  await page
    .getByLabel('Foto de perfil (opcional)')
    .setInputFiles({ name: 'avatar.png', mimeType: 'image/png', buffer: photo });
  await expect(page.locator('.avatar-xl img')).toHaveAttribute('src', /^data:image\/jpeg/);
  await expect(page.getByRole('radio', { name: 'Prisma', exact: true })).not.toBeChecked();
  await page.getByRole('button', { name: 'Salvar perfil', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Perfil salvo.' })).toBeVisible();
  await expect(page.locator('.account-avatar-small img')).toHaveAttribute(
    'src',
    /^data:image\/jpeg/,
  );
  await page.getByRole('textbox', { name: 'Nome', exact: true }).fill('Ana Costa');
  await page.getByRole('button', { name: 'Voltar ao avatar', exact: true }).click();
  await expect(page.getByRole('radio', { name: 'Prisma', exact: true })).toBeChecked();
  await page.getByRole('button', { name: 'Salvar perfil', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Perfil salvo.' })).toBeVisible();
  const login = page.getByRole('group', { name: 'Login e acesso à conta', exact: true });
  const backup = page.getByRole('group', {
    name: 'Download e recuperação da cópia na nuvem',
    exact: true,
  });
  await login.getByRole('checkbox', { name: 'Permitir somente países selecionados' }).check();
  await backup.getByRole('checkbox', { name: 'Permitir somente países selecionados' }).check();
  await login.getByRole('searchbox', { name: 'Buscar país' }).fill('Brasil');
  await expect(login.getByRole('checkbox', { name: 'Brasil BR', exact: true })).toBeChecked();
  await expect(login.getByRole('checkbox')).toHaveCount(2);
  await page.getByRole('button', { name: 'Salvar regras de acesso', exact: true }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Regras de acesso salvas.' }),
  ).toBeVisible();
  expect(policy).toMatchObject({ loginCountries: ['BR'], backupCountries: ['BR'] });
  await backup.getByRole('checkbox', { name: 'Brasil BR', exact: true }).uncheck();
  await expect(
    page.getByRole('button', { name: 'Salvar regras de acesso', exact: true }),
  ).toBeDisabled();
  await backup.getByRole('checkbox', { name: 'Permitir somente países selecionados' }).uncheck();
  await page.getByRole('button', { name: 'Salvar regras de acesso', exact: true }).click();
  await page.reload();
  await expect(page.locator('.workspace')).toBeVisible();
  await openSettings(page, 'Conta');
  await expect(page.getByRole('textbox', { name: 'Nome', exact: true })).toHaveValue('Ana Costa');
  await expect(page.locator('.account-avatar-small svg')).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Prisma', exact: true })).toBeChecked();
  await expect(page.getByRole('radio', { name: 'Noite', exact: true })).toBeChecked();
  await expect(
    page
      .getByRole('group', { name: 'Login e acesso à conta', exact: true })
      .getByRole('checkbox', { name: 'Brasil BR', exact: true }),
  ).toBeChecked();
});
