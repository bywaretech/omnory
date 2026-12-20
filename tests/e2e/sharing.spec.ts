import { expect, test, type Page } from '@playwright/test';
import { device, openSettings, signIn, synced, uniqueEmail } from './account-helpers';
import { openFresh, paste, settle } from './helpers';
const password = 'Senha compartilhada 2026';
async function createLink(page: Page, role: 'editor' | 'viewer' = 'editor', email?: string) {
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Compartilhar workspace', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Compartilhar workspace', exact: true });
  await dialog
    .getByRole('button', { name: 'Ativar sincronização neste dispositivo', exact: true })
    .click();
  await dialog
    .getByRole('radio', { name: role === 'editor' ? /^Pode editar/ : /^Somente leitura/ })
    .check();
  if (email) {
    await dialog.getByRole('radio', { name: 'Convite por e-mail', exact: true }).check();
    await dialog.getByRole('textbox', { name: 'E-mail', exact: true }).fill(email);
  }
  await dialog.getByLabel('Senha do compartilhamento', { exact: true }).fill(password);
  await dialog
    .getByRole('button', { name: email ? 'Adicionar colaborador' : 'Criar link', exact: true })
    .click();
  await expect(dialog.getByRole('status')).toContainText(
    email ? 'Convite adicionado' : 'Link criado',
  );
  return dialog.getByRole('textbox', { name: 'Link protegido', exact: true }).inputValue();
}
test('a free collaborator edits only the selected workspace, and revocation blocks subsequent access', async ({
  browser,
}) => {
  const owner = await device(browser),
    editor = await device(browser);
  try {
    await openFresh(owner.page);
    await paste(owner.page, 'Documento para colaboração');
    await signIn(owner.page, uniqueEmail('share-owner'));
    const url = await createLink(owner.page);
    await openFresh(editor.page);
    await paste(editor.page, 'Anotação privada do colaborador');
    await settle(editor.page);
    await editor.page.goto(url);
    const join = editor.page.getByRole('dialog', {
      name: 'Abrir workspace compartilhado',
      exact: true,
    });
    const editorEmail = uniqueEmail('share-editor');
    await join.getByRole('tab', { name: 'Criar conta', exact: true }).click();
    await join.getByRole('textbox', { name: 'Nome', exact: true }).fill('Colaborador');
    await join.getByRole('textbox', { name: 'E-mail', exact: true }).fill(editorEmail);
    await join.getByRole('button', { name: 'Enviar código', exact: true }).click();
    await expect(join.getByRole('status').filter({ hasText: 'Enviamos um código' })).toBeVisible();
    const mailbox = await editor.page.request.get(
      `/api/v1/dev/mailbox?email=${encodeURIComponent(editorEmail)}`,
    );
    await join
      .getByRole('textbox', { name: 'Código de 6 dígitos', exact: true })
      .fill((await mailbox.json()).code);
    await join.getByRole('button', { name: 'Criar conta', exact: true }).click();
    await join
      .getByLabel('Senha do compartilhamento', { exact: true })
      .fill('senha incorreta 2026');
    await join.getByRole('button', { name: 'Abrir workspace', exact: true }).click();
    await expect(join.getByRole('alert')).toContainText('Senha incorreta');
    await join.getByLabel('Senha do compartilhamento', { exact: true }).fill(password);
    await join.getByRole('button', { name: 'Abrir workspace', exact: true }).click();
    await expect(join).not.toBeVisible();
    await expect(editor.page.locator('.block')).toContainText('Documento para colaboração');
    await expect(editor.page.locator('.block', { hasText: 'Anotação privada' })).toHaveCount(0);
    await paste(editor.page, 'Edição feita pelo colaborador gratuito');
    await openSettings(editor.page, 'Sincronização');
    await editor.page.getByRole('button', { name: 'Sincronizar agora', exact: true }).click();
    await owner.page.keyboard.press('Escape');
    await openSettings(owner.page, 'Sincronização');
    await owner.page.getByRole('button', { name: 'Sincronizar agora', exact: true }).click();
    await owner.page.keyboard.press('Escape');
    await expect(
      owner.page.locator('.block', { hasText: 'Edição feita pelo colaborador gratuito' }),
    ).toHaveCount(1);
    await owner.page.getByRole('button', { name: 'Compartilhar workspace', exact: true }).click();
    await owner.page.getByRole('button', { name: 'Revogar acesso', exact: true }).click();
    await owner.page.getByRole('button', { name: 'Confirmar revogação', exact: true }).click();
    await expect(owner.page.getByText('Revogado', { exact: false })).toBeVisible();
    await editor.page.getByRole('button', { name: 'Sincronizar agora', exact: true }).click();
    await expect(
      editor.page.getByRole('heading', { name: 'Acesso revogado', exact: true }),
    ).toBeVisible();
    await expect(editor.page.locator('.block')).toHaveCount(0);
    await expect(editor.page.getByText('Edição feita pelo colaborador gratuito')).toHaveCount(0);
    const leftover = await editor.page.evaluate(async () => {
      let total = 0;
      for (const info of await indexedDB.databases()) {
        if (!info.name?.startsWith('omnory-space-')) continue;
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const request = indexedDB.open(info.name!);
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        for (const store of ['blocks', 'placements', 'assets', 'revisions'])
          if (db.objectStoreNames.contains(store))
            total += await new Promise<number>((resolve) => {
              const count = db.transaction(store).objectStore(store).count();
              count.onsuccess = () => resolve(count.result);
            });
        db.close();
      }
      return total;
    });
    expect(leftover).toBe(0);
    const switcher = editor.page.getByRole('button', { name: 'Trocar workspace', exact: true });
    await expect(switcher).toContainText('Acesso revogado');
    await switcher.click();
    const picker = editor.page.getByRole('dialog', { name: 'Workspaces', exact: true });
    const revokedRow = picker.getByRole('button', { name: /Acesso revogado/ });
    await expect(revokedRow).toHaveCount(1);
    await expect(revokedRow).toContainText('Compartilhado · edita');
    await expect(picker).toContainText('Peça um novo link ao dono');
    await picker.screenshot({ path: test.info().outputPath('workspaces-revoked.png') });
    await editor.page.keyboard.press('Escape');
    await editor.page.screenshot({ path: test.info().outputPath('access-revoked.png') });

    const dialog = owner.page.getByRole('dialog', { name: 'Compartilhar workspace', exact: true });
    await dialog.getByLabel('Senha do compartilhamento', { exact: true }).fill(password);
    await dialog.getByRole('button', { name: 'Criar link', exact: true }).click();
    const renewed = await dialog
      .getByRole('textbox', { name: 'Link protegido', exact: true })
      .inputValue();
    await editor.page.getByLabel('Novo link de compartilhamento').fill('isto não é um link');
    await editor.page.getByRole('button', { name: 'Pedir acesso novamente', exact: true }).click();
    await expect(editor.page.getByRole('alert')).toContainText('não parece um link');
    await editor.page.getByLabel('Novo link de compartilhamento').fill(renewed);
    await editor.page.getByRole('button', { name: 'Pedir acesso novamente', exact: true }).click();
    const rejoin = editor.page.getByRole('dialog', {
      name: 'Abrir workspace compartilhado',
      exact: true,
    });
    await rejoin.getByLabel('Senha do compartilhamento', { exact: true }).fill(password);
    await rejoin.getByRole('button', { name: 'Abrir workspace', exact: true }).click();
    await expect(
      editor.page.locator('.block', { hasText: 'Documento para colaboração' }),
    ).toHaveCount(1);
    await expect(
      editor.page.locator('.block', { hasText: 'Edição feita pelo colaborador gratuito' }),
    ).toHaveCount(1);
  } finally {
    await owner.context.close();
    await editor.context.close();
  }
});
test('a viewer opens a password-protected link without an account and receives no edit controls', async ({
  browser,
}) => {
  const owner = await device(browser),
    guest = await device(browser);
  try {
    await openFresh(owner.page);
    await paste(owner.page, 'Conteúdo somente para leitura');
    await signIn(owner.page, uniqueEmail('reader-owner'));
    const url = await createLink(owner.page, 'viewer');
    await openFresh(guest.page);
    const response = await guest.page.goto(url);
    expect(response?.headers()['x-robots-tag']).toContain('noindex');
    await expect(guest.page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    const join = guest.page.getByRole('dialog', {
      name: 'Abrir workspace compartilhado',
      exact: true,
    });
    await expect(join.getByRole('button', { name: 'Enviar código', exact: true })).toHaveCount(0);
    await join.getByLabel('Senha do compartilhamento', { exact: true }).fill(password);
    await join.getByRole('button', { name: 'Abrir workspace', exact: true }).click();
    await expect(guest.page.locator('.shared-reader')).toBeVisible();
    await expect(guest.page.locator('.shared-reader-blocks')).toContainText(
      'Conteúdo somente para leitura',
    );
    await expect(guest.page.locator('[contenteditable="true"]')).toHaveCount(0);
    await guest.page.reload();
    await expect(guest.page.locator('.shared-reader-blocks')).toContainText(
      'Conteúdo somente para leitura',
    );
    await guest.page.goto(url);
    await expect(join).toContainText('Você já tem acesso a este workspace neste navegador');
    await join.getByRole('button', { name: 'Entrar de novo com a senha', exact: true }).click();
    await join.getByLabel('Senha do compartilhamento', { exact: true }).fill(password);
    await join.getByRole('button', { name: 'Abrir workspace', exact: true }).click();
    await expect(join).not.toBeVisible();
    await expect(guest.page.locator('.shared-reader-blocks')).toContainText(
      'Conteúdo somente para leitura',
    );
  } finally {
    await owner.context.close();
    await guest.context.close();
  }
});
test('a direct email invitation appears only in the recipient account', async ({ browser }) => {
  const owner = await device(browser),
    recipient = await device(browser);
  const email = uniqueEmail('invited');
  try {
    await openFresh(owner.page);
    await paste(owner.page, 'Workspace reservado ao destinatário');
    await signIn(owner.page, uniqueEmail('email-owner'));
    await createLink(owner.page, 'editor', email);
    await openFresh(recipient.page);
    await signIn(recipient.page, email);
    const inbox = recipient.page.locator('section', {
      has: recipient.page.getByRole('heading', { name: 'Compartilhados comigo', exact: true }),
    });
    await inbox.getByRole('button', { name: 'Abrir workspace', exact: true }).click();
    const join = recipient.page.getByRole('dialog', {
      name: 'Abrir workspace compartilhado',
      exact: true,
    });
    await join.getByLabel('Senha do compartilhamento', { exact: true }).fill(password);
    await join.getByRole('button', { name: 'Abrir workspace', exact: true }).click();
    await expect(recipient.page.locator('.block')).toContainText(
      'Workspace reservado ao destinatário',
    );
  } finally {
    await owner.context.close();
    await recipient.context.close();
  }
});

test('the sharing picker selects a workspace and excludes content from the others', async ({
  browser,
}) => {
  const owner = await device(browser),
    guest = await device(browser);
  const email = uniqueEmail('workspace-owner');
  try {
    await openFresh(owner.page);
    await paste(owner.page, 'Privado em outro workspace');
    await signIn(owner.page, email);
    await owner.page.keyboard.press('Escape');
    await owner.page.getByRole('button', { name: 'Trocar workspace', exact: true }).click();
    const picker = owner.page.getByRole('dialog', { name: 'Workspaces', exact: true });
    await picker
      .getByRole('textbox', { name: 'Nome do novo workspace', exact: true })
      .fill('Equipe compartilhada');
    await picker.getByRole('button', { name: 'Criar workspace', exact: true }).click();
    await expect(
      owner.page.getByRole('button', { name: 'Trocar workspace', exact: true }),
    ).toContainText('Equipe compartilhada');
    await expect(picker).not.toBeVisible();
    await paste(owner.page, 'Conteúdo exclusivo da equipe');
    await signIn(owner.page, email);
    const url = await createLink(owner.page, 'viewer');
    await expect(
      owner.page
        .getByRole('combobox', { name: 'Workspace', exact: true })
        .locator('option:checked'),
    ).toHaveText('Equipe compartilhada');
    await owner.page
      .getByRole('combobox', { name: 'Workspace', exact: true })
      .selectOption({ label: 'Meu espaço' });
    await expect(
      owner.page.getByRole('dialog', { name: 'Compartilhar workspace', exact: true }),
    ).toBeVisible();
    await expect(
      owner.page
        .getByRole('combobox', { name: 'Workspace', exact: true })
        .locator('option:checked'),
    ).toHaveText('Meu espaço');
    await owner.page
      .getByRole('combobox', { name: 'Workspace', exact: true })
      .selectOption({ label: 'Equipe compartilhada' });
    await expect(
      owner.page.getByRole('heading', { name: 'Links e colaboradores', exact: true }),
    ).toBeVisible();
    for (const width of [320, 768, 1024, 1440]) {
      await owner.page.setViewportSize({ width, height: 960 });
      const body = owner.page.locator('.sharing-dialog');
      expect(await body.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    }
    await owner.page.screenshot({ path: test.info().outputPath('sharing-settings.png') });
    await openFresh(guest.page);
    await guest.page.goto(url);
    const join = guest.page.getByRole('dialog', {
      name: 'Abrir workspace compartilhado',
      exact: true,
    });
    await join.getByLabel('Senha do compartilhamento', { exact: true }).fill(password);
    await join.getByRole('button', { name: 'Abrir workspace', exact: true }).click();
    await expect(guest.page.locator('.shared-reader-blocks')).toContainText(
      'Conteúdo exclusivo da equipe',
    );
    await expect(guest.page.locator('.shared-reader-blocks')).not.toContainText(
      'Privado em outro workspace',
    );
  } finally {
    await owner.context.close();
    await guest.context.close();
  }
});

test('the owner opening their own link is told why there is nothing to accept', async ({
  page,
  context,
}) => {
  await openFresh(page);
  await paste(page, 'Conteúdo do dono');
  await settle(page);
  await signIn(page, uniqueEmail('own-link'));
  const url = await createLink(page);
  const tab = await context.newPage();
  await tab.goto(url);
  const join = tab.getByRole('dialog', { name: 'Abrir workspace compartilhado', exact: true });
  await expect(join).toContainText('Este link é do seu próprio workspace');
  await expect(join.getByLabel('Senha do compartilhamento', { exact: true })).toHaveCount(0);
});

test('collaborators receive each other’s edits within seconds over the live channel', async ({
  browser,
}) => {
  const owner = await device(browser),
    editor = await device(browser);
  try {
    const sockets: string[] = [];
    editor.page.on('websocket', (socket) => sockets.push(socket.url()));
    await openFresh(owner.page);
    await paste(owner.page, 'Documento base');
    await signIn(owner.page, uniqueEmail('live-owner'));
    const url = await createLink(owner.page);
    await openFresh(editor.page);
    await editor.page.goto(url);
    const join = editor.page.getByRole('dialog', {
      name: 'Abrir workspace compartilhado',
      exact: true,
    });
    const editorEmail = uniqueEmail('live-editor');
    await join.getByRole('tab', { name: 'Criar conta', exact: true }).click();
    await join.getByRole('textbox', { name: 'Nome', exact: true }).fill('Colaborador');
    await join.getByRole('textbox', { name: 'E-mail', exact: true }).fill(editorEmail);
    await join.getByRole('button', { name: 'Enviar código', exact: true }).click();
    await expect(join.getByRole('status').filter({ hasText: 'Enviamos um código' })).toBeVisible();
    const mailbox = await editor.page.request.get(
      `/api/v1/dev/mailbox?email=${encodeURIComponent(editorEmail)}`,
    );
    await join
      .getByRole('textbox', { name: 'Código de 6 dígitos', exact: true })
      .fill((await mailbox.json()).code);
    await join.getByRole('button', { name: 'Criar conta', exact: true }).click();
    await join.getByLabel('Senha do compartilhamento', { exact: true }).fill(password);
    await join.getByRole('button', { name: 'Abrir workspace', exact: true }).click();
    await expect(editor.page.locator('.block')).toContainText('Documento base');
    await owner.page.keyboard.press('Escape');

    await paste(owner.page, 'Nota enviada ao vivo pelo dono');
    await expect(
      editor.page.locator('.block', { hasText: 'Nota enviada ao vivo pelo dono' }),
    ).toHaveCount(1, { timeout: 9_000 });
    await paste(editor.page, 'Resposta ao vivo do colaborador');
    await expect(
      owner.page.locator('.block', { hasText: 'Resposta ao vivo do colaborador' }),
    ).toHaveCount(1, { timeout: 9_000 });
    expect(sockets.some((address) => address.includes('/live'))).toBe(true);
  } finally {
    await owner.context.close();
    await editor.context.close();
  }
});

test('signing in with another account on a synced workspace explains why sharing is unavailable', async ({
  page,
}) => {
  await openFresh(page);
  await paste(page, 'Conteúdo da conta dona');
  await settle(page);
  await signIn(page, uniqueEmail('real-owner'));
  await createLink(page);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Conta e perfil', exact: true }).click();
  await page.getByRole('button', { name: 'Sair', exact: true }).click();
  await signIn(page, uniqueEmail('other-account'));
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Compartilhar workspace', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Compartilhar workspace', exact: true });
  await expect(dialog).toContainText('pertence a outra conta');
  await expect(dialog.getByRole('button', { name: 'Criar link', exact: true })).toHaveCount(0);
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await dialog
    .getByRole('button', { name: 'Usar minha conta neste workspace', exact: true })
    .click();
  await dialog.getByLabel('Senha do compartilhamento', { exact: true }).fill(password);
  await dialog.getByRole('button', { name: 'Criar link', exact: true }).click();
  await expect(dialog.getByRole('status')).toContainText('Link criado');
  await page.keyboard.press('Escape');
  await expect(page.locator('.block', { hasText: 'Conteúdo da conta dona' })).toHaveCount(1);
});

test('signing out and back in keeps everything, and what was done while signed out reaches the cloud', async ({
  browser,
}) => {
  const owner = await device(browser),
    reader = await device(browser);
  try {
    const email = uniqueEmail('continuity');
    await openFresh(owner.page);
    await paste(owner.page, 'Escrito antes de sair');
    await settle(owner.page);
    await signIn(owner.page, email);
    await openSettings(owner.page, 'Sincronização');
    await owner.page
      .getByRole('button', { name: 'Ativar sincronização neste dispositivo' })
      .click();
    await synced(owner.page);
    await owner.page.keyboard.press('Escape');

    await owner.page.getByRole('button', { name: 'Conta e perfil', exact: true }).click();
    await owner.page.getByRole('button', { name: 'Sair', exact: true }).click();
    await owner.page.keyboard.press('Escape');
    await expect(owner.page.locator('.block', { hasText: 'Escrito antes de sair' })).toHaveCount(1);
    await paste(owner.page, 'Escrito enquanto deslogado');
    await settle(owner.page);
    await owner.page.reload();
    await expect(
      owner.page.locator('.block', { hasText: 'Escrito enquanto deslogado' }),
    ).toHaveCount(1);

    await signIn(owner.page, email);
    await openSettings(owner.page, 'Sincronização');
    await synced(owner.page);
    await owner.page.keyboard.press('Escape');
    await expect(owner.page.locator('.block')).toHaveCount(2);

    await owner.page.getByRole('button', { name: 'Compartilhar workspace', exact: true }).click();
    const dialog = owner.page.getByRole('dialog', { name: 'Compartilhar workspace', exact: true });
    await dialog.getByRole('radio', { name: /^Somente leitura/ }).check();
    await dialog.getByLabel('Senha do compartilhamento', { exact: true }).fill(password);
    await dialog.getByRole('button', { name: 'Criar link', exact: true }).click();
    await expect(dialog.getByRole('status')).toContainText('Link criado');
    const url = await dialog
      .getByRole('textbox', { name: 'Link protegido', exact: true })
      .inputValue();

    await openFresh(reader.page);
    await reader.page.goto(url);
    const join = reader.page.getByRole('dialog', {
      name: 'Abrir workspace compartilhado',
      exact: true,
    });
    await join.getByLabel('Senha do compartilhamento', { exact: true }).fill(password);
    await join.getByRole('button', { name: 'Abrir workspace', exact: true }).click();
    const blocks = reader.page.locator('.shared-reader-blocks');
    await expect(blocks).toContainText('Escrito antes de sair');
    await expect(blocks).toContainText('Escrito enquanto deslogado');
  } finally {
    await owner.context.close();
    await reader.context.close();
  }
});
