import { expect, test } from '@playwright/test';
import { device, openSettings, signIn, synced, uniqueEmail } from './account-helpers';
import { openFresh, paste } from './helpers';

test('two signed-in devices stay in sync through the encrypted relay', async ({ browser }) => {
  const email = uniqueEmail('sync');
  const a = await device(browser);
  const b = await device(browser);
  const relay: string[] = [];
  a.page.on('request', (request) => {
    if (request.url().includes('/api/v1/vaults/') && request.method() === 'POST')
      relay.push(request.postData() ?? '');
  });

  await openFresh(a.page);
  await paste(a.page, 'Ata confidencial da reunião de outubro');
  await openSettings(a.page, 'Sincronização');
  await expect(a.page.getByText('Entre na sua conta para ativar a sincronização')).toBeVisible();
  await signIn(a.page, email);
  await expect(a.page.getByTestId('account-plan')).toHaveText('Free');
  await openSettings(a.page, 'Sincronização');
  await a.page.getByRole('button', { name: 'Ativar sincronização neste dispositivo' }).click();
  await synced(a.page);
  await expect(a.page.getByTestId('sync-usage')).toContainText('Uso no servidor');
  await a.page.getByRole('button', { name: 'Gerar código de pareamento' }).click();
  const code = (await a.page.getByTestId('pairing-code').innerText()).trim();
  expect(code).toMatch(/^omnory-sync:/);
  expect(relay.join('')).not.toContain('confidencial');

  await openFresh(b.page);
  await signIn(b.page, email);
  await expect(b.page.getByTestId('account-sessions').locator('li')).toHaveCount(2);
  await expect(b.page.getByTestId('account-sessions')).toContainText('esta sessão');
  await openSettings(b.page, 'Sincronização');
  await b.page.getByRole('textbox', { name: 'Entrar com um código de pareamento' }).fill(code);
  await b.page.getByRole('button', { name: 'Conectar a este espaço' }).click();
  await synced(b.page);
  await b.page.keyboard.press('Escape');
  await expect(b.page.locator('.block')).toContainText('Ata confidencial da reunião de outubro');

  await paste(b.page, 'Resposta escrita no segundo dispositivo');
  await openSettings(b.page, 'Sincronização');
  await b.page.getByRole('button', { name: 'Sincronizar agora' }).click();
  await synced(b.page);
  await a.page.getByRole('button', { name: 'Sincronizar agora' }).click();
  await a.page.keyboard.press('Escape');
  await expect(
    a.page.locator('.block').filter({ hasText: 'Resposta escrita no segundo dispositivo' }),
  ).toHaveCount(1, { timeout: 15_000 });
  await expect(a.page.locator('.sync-indicator')).toBeVisible();
  await a.context.close();
  await b.context.close();
});

test('a pairing code from another account is refused with a clear explanation', async ({
  browser,
}) => {
  const a = await device(browser);
  const b = await device(browser);
  await openFresh(a.page);
  await signIn(a.page, uniqueEmail('owner'));
  await openSettings(a.page, 'Sincronização');
  await a.page.getByRole('button', { name: 'Ativar sincronização neste dispositivo' }).click();
  await synced(a.page);
  await a.page.getByRole('button', { name: 'Gerar código de pareamento' }).click();
  const code = (await a.page.getByTestId('pairing-code').innerText()).trim();

  await openFresh(b.page);
  await signIn(b.page, uniqueEmail('stranger'));
  await openSettings(b.page, 'Sincronização');
  await b.page.getByRole('textbox', { name: 'Entrar com um código de pareamento' }).fill(code);
  await b.page.getByRole('button', { name: 'Conectar a este espaço' }).click();
  await expect(b.page.getByRole('alert')).toContainText(
    'Este código é de um espaço de outra conta',
  );
  await a.context.close();
  await b.context.close();
});

test('exceeding the plan pauses sync without losing data and upgrading resumes it', async ({
  page,
}) => {
  const email = uniqueEmail('quota');
  await openFresh(page);
  await signIn(page, email);
  await openSettings(page, 'Sincronização');
  await page.getByRole('button', { name: 'Ativar sincronização neste dispositivo' }).click();
  await synced(page);
  await page.keyboard.press('Escape');
  const large = `Relatório extenso ${'conteúdo cifrado '.repeat(3000)}`;
  await paste(page, large);
  await openSettings(page, 'Sincronização');
  await expect(
    page.getByRole('status').filter({ hasText: 'Sincronização pausada: o espaço do plano acabou' }),
  ).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.locator('.sync-indicator')).toHaveAttribute('data-phase', 'blocked');

  await page.reload();
  await page.getByRole('radio', { name: 'Lista', exact: true }).check();
  await expect(page.getByText('Relatório extenso').first()).toBeVisible();

  await openSettings(page, 'Sincronização');
  await page.getByRole('button', { name: 'Ver planos', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Conta', selected: true })).toBeVisible();
  await expect(page.getByText('R$ 19/mês')).toBeVisible();
  await page.getByRole('button', { name: 'Assinar Pro', exact: true }).click();
  await page.waitForURL((url) => url.pathname === '/' && !url.search.includes('billing'));
  await expect(page.getByText('Assinatura confirmada')).toBeVisible({ timeout: 15_000 });
  await openSettings(page, 'Conta');
  await expect(page.getByTestId('account-plan')).toHaveText('Pro');
  await openSettings(page, 'Sincronização');
  await synced(page);
});

test('account data can be exported and the account deleted while local content stays', async ({
  page,
}) => {
  const email = uniqueEmail('rights');
  await openFresh(page);
  await paste(page, 'Nota que deve continuar no dispositivo');
  await signIn(page, email);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Exportar dados da conta', exact: true }).click(),
  ]);
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
  const exported = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
    account: { email: string };
  };
  expect(exported.account.email).toBe(email);

  await page.getByRole('button', { name: 'Excluir conta', exact: true }).click();
  const confirm = page.getByRole('button', { name: 'Excluir definitivamente', exact: true });
  await expect(confirm).toBeDisabled();
  await page.getByRole('textbox', { name: `Digite ${email} para confirmar` }).fill(email);
  await confirm.click();
  await expect(page.getByText('Conta excluída')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Enviar código', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(
    page.locator('.block').filter({ hasText: 'Nota que deve continuar no dispositivo' }),
  ).toHaveCount(1);
});

test('sync settings keep recovery accessible and require confirmation before disconnecting', async ({
  page,
}) => {
  await openFresh(page);
  await paste(page, 'Conteúdo preservado ao desconectar');
  await openSettings(page, 'Sincronização');
  await expect(page.getByText('Experimental — ainda sem revisão de segurança externa')).toHaveCount(
    0,
  );
  await expect(page.getByText('Seu espaço, em todos os dispositivos')).toBeVisible();
  await signIn(page, uniqueEmail('sync-settings'));
  await openSettings(page, 'Sincronização');
  await page.getByRole('button', { name: 'Ativar sincronização neste dispositivo' }).click();
  await synced(page);
  await page.getByRole('button', { name: 'Mostrar código de recuperação', exact: true }).click();
  await expect(page.getByTestId('sync-recovery-code')).toBeVisible();
  await page.getByRole('button', { name: 'Ocultar código', exact: true }).click();
  await expect(page.getByTestId('sync-recovery-code')).toHaveCount(0);

  await page.route('**/api/v1/vaults/*/invites', async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: { ...(await response.json()), expiresAt: Date.now() - 60_000 },
    });
  });
  await page.getByRole('button', { name: 'Gerar código de pareamento', exact: true }).click();
  await expect(page.getByText('Este código expirou.', { exact: false })).toBeVisible();
  await expect(page.getByTestId('pairing-code')).toHaveCount(0);
  await page.unroute('**/api/v1/vaults/*/invites');
  await page.getByRole('button', { name: 'Gerar novo código', exact: true }).click();
  await expect(page.getByTestId('pairing-code')).toBeVisible();
  await expect(page.getByText('Válido até', { exact: false })).toBeVisible();
  await page
    .getByRole('button', { name: 'Trocar a chave e desconectar os outros', exact: true })
    .click();
  await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Confirmar troca de chave', exact: true }),
  ).toHaveCount(0);
  await page.getByText('Gerenciar a conexão', { exact: true }).click();
  await page.getByRole('button', { name: 'Apagar cópia do servidor', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Confirmar exclusão da cópia', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sincronizar agora', exact: true })).toBeVisible();

  for (const width of [320, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 960 });
    const panel = page.locator('.sync-panel');
    await expect(panel).toBeVisible();
    expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  }
  await page.screenshot({ path: test.info().outputPath('sync-settings.png') });
  await page.getByRole('button', { name: 'Desconectar este dispositivo', exact: true }).click();
  await page.getByRole('button', { name: 'Confirmar desconexão', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Ativar sincronização neste dispositivo' }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(
    page.locator('.block', { hasText: 'Conteúdo preservado ao desconectar' }),
  ).toBeVisible();
});

test('a large attachment crosses in parts, survives a lost request and arrives intact', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const email = uniqueEmail('parts');
  const a = await device(browser);
  const b = await device(browser);
  const sent: string[] = [];
  let dropped = false;
  await a.page.route('**/api/v1/vaults/*/blobs/*/upload/*/parts/*', async (route) => {
    const part = route.request().url().split('/').pop()!;
    if (part === '2' && !dropped) {
      dropped = true;
      return route.abort('connectionreset');
    }
    sent.push(part);
    await route.continue();
  });

  await openFresh(a.page);
  await signIn(a.page, email);
  await openSettings(a.page, 'Conta');
  await a.page.getByRole('button', { name: 'Assinar Pro', exact: true }).click();
  await a.page.waitForURL((url) => url.pathname === '/' && !url.search.includes('billing'));
  await expect(a.page.getByText('Assinatura confirmada')).toBeVisible({ timeout: 15_000 });
  await a.page.keyboard.press('Escape');

  const size = 12 * 1024 * 1024 + 321;
  await a.page.evaluate((length) => {
    const bytes = new Uint8Array(length);
    for (let i = 0; i < length; i++) bytes[i] = (i * 31 + (i >> 11)) & 0xff;
    const data = new DataTransfer();
    data.items.add(new File([bytes], 'grande.bin', { type: 'application/octet-stream' }));
    window.dispatchPaste(data);
  }, size);
  await expect(a.page.locator('.block')).toContainText('grande.bin');

  await openSettings(a.page, 'Sincronização');
  await a.page.getByRole('button', { name: 'Ativar sincronização neste dispositivo' }).click();
  await synced(a.page);
  await expect.poll(() => sent.join(), { timeout: 60_000 }).toBe('1,2,3');
  expect(dropped).toBe(true);
  await synced(a.page);
  await a.page.getByRole('button', { name: 'Gerar código de pareamento' }).click();
  const code = (await a.page.getByTestId('pairing-code').innerText()).trim();

  await openFresh(b.page);
  await signIn(b.page, email);
  const downloaded = b.page.waitForResponse(
    (r) => /\/blobs\/[0-9a-f]{64}$/.test(r.url()) && r.request().method() === 'GET',
    { timeout: 60_000 },
  );
  await openSettings(b.page, 'Sincronização');
  await b.page.getByRole('textbox', { name: 'Entrar com um código de pareamento' }).fill(code);
  await b.page.getByRole('button', { name: 'Conectar a este espaço' }).click();
  expect((await downloaded).status()).toBe(200);
  await synced(b.page);
  await b.page.keyboard.press('Escape');
  await expect(b.page.locator('.block')).toContainText('grande.bin');

  // The file as each browser stored it, found by size among its local records.
  const stored = (page: typeof a.page) =>
    page.evaluate(async (length) => {
      const done = <T>(request: IDBRequest<T>) =>
        new Promise<T>((resolve, reject) => {
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
      const binary = (value: unknown, depth: number): Blob | Uint8Array | null => {
        if (value instanceof Blob) return value.size === length ? value : null;
        if (value instanceof ArrayBuffer)
          return value.byteLength === length ? new Uint8Array(value) : null;
        if (value instanceof Uint8Array) return value.byteLength === length ? value : null;
        if (depth === 0 || typeof value !== 'object' || value === null) return null;
        for (const inner of Object.values(value)) {
          const found = binary(inner, depth - 1);
          if (found) return found;
        }
        return null;
      };
      for (const { name } of await indexedDB.databases()) {
        const db = await done(indexedDB.open(name!));
        for (const store of db.objectStoreNames) {
          const records = await done(db.transaction(store).objectStore(store).getAll());
          for (const record of records) {
            const value = binary(record, 3);
            if (!value) continue;
            const bytes = value instanceof Blob ? await value.arrayBuffer() : value;
            const hash = new Uint8Array(
              await crypto.subtle.digest('SHA-256', bytes as BufferSource),
            );
            db.close();
            return [...hash].map((n) => n.toString(16).padStart(2, '0')).join('');
          }
        }
        db.close();
      }
      return 'not found';
    }, size);
  const original = await stored(a.page);
  expect(original).toMatch(/^[0-9a-f]{64}$/);
  await expect.poll(() => stored(b.page), { timeout: 30_000 }).toBe(original);
  await a.context.close();
  await b.context.close();
});
