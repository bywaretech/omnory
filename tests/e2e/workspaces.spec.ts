import { expect, test, type Page } from '@playwright/test';
import { signIn, openSettings, synced, uniqueEmail } from './account-helpers';
import { openFresh, paste, pasteFile, search, settle } from './helpers';

async function picker(page: Page) {
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Trocar workspace', exact: true }).click();
  return page.getByRole('dialog', { name: 'Workspaces', exact: true });
}
async function createSpace(page: Page, name: string) {
  const dialog = await picker(page);
  await dialog.getByRole('textbox', { name: 'Nome do novo workspace', exact: true }).fill(name);
  await dialog.getByRole('button', { name: 'Criar workspace', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Trocar workspace', exact: true })).toContainText(
    name,
  );
  await expect(dialog).not.toBeVisible();
}
async function switchSpace(page: Page, name: string) {
  const dialog = await picker(page);
  await dialog.getByRole('button', { name, exact: true }).click();
  await expect(page.getByRole('button', { name: 'Trocar workspace', exact: true })).toContainText(
    name,
  );
  await expect(dialog).not.toBeVisible();
}

test('workspaces isolate boards and search, keep the original, and reopen the last space', async ({
  page,
}) => {
  const problems = await openFresh(page);
  await paste(page, 'Conteúdo pessoal que não pertence ao trabalho');
  await settle(page);
  await createSpace(page, 'Trabalho');
  await expect(page.locator('.block')).toHaveCount(0);
  await paste(page, 'Planejamento exclusivo do trabalho');
  await settle(page);
  await search(page, 'pessoal');
  await expect(page.locator('.search-empty')).toBeVisible();
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await switchSpace(page, 'Meu espaço');
  await expect(page.locator('.block')).toHaveCount(1);
  await expect(page.locator('.block')).toContainText('Conteúdo pessoal');
  await switchSpace(page, 'Trabalho');
  await expect(page.locator('.block')).toContainText('Planejamento exclusivo');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Trocar workspace', exact: true })).toContainText(
    'Trabalho',
  );
  await expect(page.locator('.block')).toContainText('Planejamento exclusivo');
  const dialog = await picker(page);
  await dialog
    .getByRole('textbox', { name: 'Renomear workspace atual', exact: true })
    .fill('Projetos');
  await dialog.getByRole('button', { name: 'Aplicar', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Trocar workspace', exact: true })).toContainText(
    'Projetos',
  );
  expect(problems).toEqual([]);
});

test('a workspace bundle restores all spaces as new local spaces without replacing existing content', async ({
  page,
  browser,
}) => {
  await openFresh(page);
  await paste(page, 'Pessoal no backup');
  await settle(page);
  await createSpace(page, 'Trabalho');
  await paste(page, 'Trabalho no backup');
  await settle(page);
  await page.keyboard.press('ControlOrMeta+,');
  await page.getByRole('tab', { name: 'Dados', exact: true }).click();
  await page.getByRole('button', { name: 'Criar backup…', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Incluir todos os workspaces', exact: true }).check();
  await page
    .getByRole('checkbox', { name: 'Cifrar backup com senha (recomendado)', exact: true })
    .uncheck();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Criar backup', exact: true }).click(),
  ]);
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  const context = await browser.newContext({
    locale: 'pt-BR',
    viewport: { width: 1440, height: 900 },
  });
  try {
    const restored = await context.newPage();
    await openFresh(restored);
    await paste(restored, 'Original local deve sobreviver');
    await settle(restored);
    await restored.keyboard.press('ControlOrMeta+,');
    await restored.getByRole('tab', { name: 'Dados', exact: true }).click();
    await restored.getByRole('button', { name: 'Restaurar backup…', exact: true }).click();
    await restored
      .getByRole('dialog', { name: 'Restaurar backup', exact: true })
      .locator('input[type=file]')
      .setInputFiles({
        name: 'workspaces.omnory',
        mimeType: 'application/octet-stream',
        buffer: Buffer.concat(chunks),
      });
    await expect(
      restored.getByText('Este arquivo contém 2 workspaces.', { exact: false }),
    ).toBeVisible();
    await restored.getByRole('button', { name: 'Restaurar', exact: true }).click();
    await expect(
      restored.getByRole('button', { name: 'Trocar workspace', exact: true }),
    ).toContainText('Trabalho');
    await expect(restored.locator('.block')).toContainText('Trabalho no backup');
    await switchSpace(restored, 'Workspace');
    await expect(restored.locator('.block')).toContainText('Pessoal no backup');
    await switchSpace(restored, 'Meu espaço');
    await expect(restored.locator('.block')).toContainText('Original local deve sobreviver');
  } finally {
    await context.close();
  }
});

test('a protected workspace stays locked after switching while a local workspace remains accessible', async ({
  page,
}) => {
  await openFresh(page);
  await paste(page, 'Dado confidencial do espaço protegido');
  await settle(page);
  await page.keyboard.press('ControlOrMeta+,');
  await page.getByRole('tab', { name: 'Privacidade', exact: true }).click();
  await page.getByRole('button', { name: 'Ativar proteção…', exact: true }).click();
  await page.locator('input[type=password]').nth(0).fill('senha-forte-do-espaco');
  await page.locator('input[type=password]').nth(1).fill('senha-forte-do-espaco');
  await page.getByRole('button', { name: 'Confirmar', exact: true }).click();
  await page.getByRole('button', { name: 'Guardei a chave', exact: true }).click();
  await createSpace(page, 'Pessoal');
  await paste(page, 'Conteúdo pessoal livre');
  await settle(page);
  const dialog = await picker(page);
  await dialog.getByRole('button', { name: 'Meu espaço', exact: true }).click();
  await expect(page.locator('.lock-screen')).toBeVisible();
  await expect(page.locator('.block')).toHaveCount(0);
  await page.locator('input[type=password]').fill('senha-forte-do-espaco');
  await page.getByRole('button', { name: 'Desbloquear', exact: true }).click();
  await expect(page.locator('.block')).toContainText('Dado confidencial');
  await switchSpace(page, 'Pessoal');
  await expect(page.locator('.block')).toContainText('Conteúdo pessoal livre');
});

test('each workspace has its own cloud connection and recovery restores its encrypted name and board', async ({
  page,
  browser,
}) => {
  const email = uniqueEmail('workspaces-cloud');
  await openFresh(page);
  await paste(page, 'Pessoal não deve aparecer no trabalho');
  await settle(page);
  await createSpace(page, 'Trabalho');
  await paste(page, 'Documento exclusivo de trabalho');
  await settle(page);
  await signIn(page, email);
  await page
    .getByRole('checkbox', { name: 'Salvar os dados deste espaço na nuvem', exact: true })
    .check();
  await expect(page.getByText('Nuvem ativada.', { exact: false })).toBeVisible();
  await openSettings(page, 'Sincronização');
  await synced(page);
  await page.getByRole('button', { name: 'Mostrar código de recuperação', exact: true }).click();
  const code = await page.getByTestId('sync-recovery-code').innerText();
  await switchSpace(page, 'Meu espaço');
  await signIn(page, email);
  await expect(
    page.getByRole('checkbox', { name: 'Salvar os dados deste espaço na nuvem', exact: true }),
  ).not.toBeChecked();
  const context = await browser.newContext({
    locale: 'pt-BR',
    viewport: { width: 1440, height: 900 },
  });
  try {
    const restored = await context.newPage();
    await openFresh(restored);
    await signIn(restored, email);
    await openSettings(restored, 'Sincronização');
    await restored.getByRole('textbox', { name: /Entrar com um código de pareamento/ }).fill(code);
    await restored.getByRole('button', { name: 'Conectar a este espaço', exact: true }).click();
    await synced(restored);
    await restored.keyboard.press('Escape');
    await expect(
      restored.getByRole('button', { name: 'Trocar workspace', exact: true }),
    ).toContainText('Trabalho');
    await expect(restored.locator('.block')).toHaveCount(1);
    await expect(restored.locator('.block')).toContainText('Documento exclusivo de trabalho');
  } finally {
    await context.close();
  }
});

test('an encrypted bundle unlocks protected source spaces and protects the imported boards with the archive password', async ({
  page,
  browser,
}) => {
  await openFresh(page);
  await paste(page, 'Segredo em workspace protegido');
  await settle(page);
  await page.keyboard.press('ControlOrMeta+,');
  await page.getByRole('tab', { name: 'Privacidade', exact: true }).click();
  await page.getByRole('button', { name: 'Ativar proteção…', exact: true }).click();
  await page.locator('input[type=password]').nth(0).fill('senha-original-forte');
  await page.locator('input[type=password]').nth(1).fill('senha-original-forte');
  await page.getByRole('button', { name: 'Confirmar', exact: true }).click();
  await page.getByRole('button', { name: 'Guardei a chave', exact: true }).click();
  await createSpace(page, 'Trabalho');
  await paste(page, 'Trabalho para backup');
  await settle(page);
  await page.keyboard.press('ControlOrMeta+,');
  await page.getByRole('tab', { name: 'Dados', exact: true }).click();
  await page.getByRole('button', { name: 'Criar backup…', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Incluir todos os workspaces', exact: true }).check();
  await page
    .getByLabel('Senha do workspace “Meu espaço”', { exact: true })
    .fill('senha-original-forte');
  await page.getByLabel('Senha', { exact: true }).fill('senha-do-backup-global');
  await page.getByLabel('Confirmar senha', { exact: true }).fill('senha-do-backup-global');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Criar backup', exact: true }).click(),
  ]);
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
  const context = await browser.newContext({
    locale: 'pt-BR',
    viewport: { width: 1440, height: 900 },
  });
  try {
    const target = await context.newPage();
    await openFresh(target);
    await target.keyboard.press('ControlOrMeta+,');
    await target.getByRole('tab', { name: 'Dados', exact: true }).click();
    await target.getByRole('button', { name: 'Restaurar backup…', exact: true }).click();
    await target
      .getByRole('dialog', { name: 'Restaurar backup', exact: true })
      .locator('input[type=file]')
      .setInputFiles({
        name: 'todos.omnory',
        mimeType: 'application/octet-stream',
        buffer: Buffer.concat(chunks),
      });
    await target
      .getByLabel('Este backup está cifrado. Digite a senha usada ao criá-lo.')
      .fill('senha-do-backup-global');
    await target.getByRole('button', { name: 'Continuar', exact: true }).click();
    await expect(
      target.getByText('Este arquivo contém 2 workspaces.', { exact: false }),
    ).toBeVisible();
    await target.getByRole('button', { name: 'Restaurar', exact: true }).click();
    await expect(target.locator('.block')).toContainText('Trabalho para backup');
    const dialog = await picker(target);
    await dialog.getByRole('button', { name: 'Workspace', exact: true }).click();
    await expect(target.locator('.lock-screen')).toBeVisible();
    await target.locator('input[type=password]').fill('senha-do-backup-global');
    await target.getByRole('button', { name: 'Desbloquear', exact: true }).click();
    await expect(target.locator('.block')).toContainText('Segredo em workspace protegido');
  } finally {
    await context.close();
  }
});

test('pasting an attachment into another workspace never creates a block without its file', async ({
  page,
}) => {
  const problems = await openFresh(page);
  await pasteFile(page, 'original.bin', 'application/octet-stream', 'original preserved');
  await settle(page);
  await expect(page.locator('.block')).toHaveCount(1);
  const payload = await page.evaluate(() => {
    const data = new DataTransfer();
    const event = new Event('copy', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: data });
    document.dispatchEvent(event);
    return data.getData('application/x-omnory+json');
  });
  expect(payload).not.toBe('');
  await createSpace(page, 'Destino');
  const pastePayload = () =>
    page.evaluate((value) => {
      const data = new DataTransfer();
      data.setData('application/x-omnory+json', value);
      window.dispatchPaste(data);
    }, payload);
  await pastePayload();
  await expect(
    page.getByText('Os arquivos copiados não estão neste workspace.', { exact: false }),
  ).toBeVisible();
  await expect(page.locator('.block')).toHaveCount(0);
  await switchSpace(page, 'Meu espaço');
  await pastePayload();
  await expect(page.locator('.block')).toHaveCount(2);
  await settle(page);
  expect(problems).toEqual([]);
});
