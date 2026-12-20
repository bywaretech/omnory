import { expect, test, type Browser, type Page } from '@playwright/test';
import { device, signIn, uniqueEmail } from './account-helpers';
import { openFresh, paste } from './helpers';

const password = 'Senha compartilhada 2026';

async function createLink(page: Page, role: 'editor' | 'viewer') {
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Compartilhar workspace', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Compartilhar workspace', exact: true });
  await dialog
    .getByRole('button', { name: 'Ativar sincronização neste dispositivo', exact: true })
    .click();
  await dialog
    .getByRole('radio', { name: role === 'editor' ? /^Pode editar/ : /^Somente leitura/ })
    .check();
  await dialog.getByLabel('Senha do compartilhamento', { exact: true }).fill(password);
  await dialog.getByRole('button', { name: 'Criar link', exact: true }).click();
  await expect(dialog.getByRole('status')).toContainText('Link criado');
  const url = await dialog
    .getByRole('textbox', { name: 'Link protegido', exact: true })
    .inputValue();
  await expect(async () => {
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden({ timeout: 500 });
  }).toPass();
  return url;
}

const joinedAs = new WeakMap<Page, string>();

async function join(page: Page, url: string, name: string) {
  await openFresh(page);
  await page.goto(url);
  const dialog = page.getByRole('dialog', { name: 'Abrir workspace compartilhado', exact: true });
  const email = uniqueEmail('collab-guest');
  joinedAs.set(page, email);
  await dialog.getByRole('tab', { name: 'Criar conta', exact: true }).click();
  await dialog.getByRole('textbox', { name: 'Nome', exact: true }).fill(name);
  await dialog.getByRole('textbox', { name: 'E-mail', exact: true }).fill(email);
  await dialog.getByRole('button', { name: 'Enviar código', exact: true }).click();
  await expect(dialog.getByRole('status').filter({ hasText: 'Enviamos um código' })).toBeVisible();
  const mailbox = await page.request.get(`/api/v1/dev/mailbox?email=${encodeURIComponent(email)}`);
  await dialog
    .getByRole('textbox', { name: 'Código de 6 dígitos', exact: true })
    .fill((await mailbox.json()).code);
  await dialog.getByRole('button', { name: 'Criar conta', exact: true }).click();
  await dialog.getByLabel('Senha do compartilhamento', { exact: true }).fill(password);
  await dialog.getByRole('button', { name: 'Abrir workspace', exact: true }).click();
  await expect(dialog).not.toBeVisible();
}

async function pair(browser: Browser, seed: string) {
  const owner = await device(browser),
    guest = await device(browser);
  await openFresh(owner.page);
  await paste(owner.page, seed);
  await signIn(owner.page, uniqueEmail('collab-owner'));
  const url = await createLink(owner.page, 'editor');
  await join(guest.page, url, 'Bruna Colaboradora');
  await expect(guest.page.locator('.block')).toContainText(seed);
  const close = async () => {
    await owner.context.close();
    await guest.context.close();
  };
  return { a: owner.page, b: guest.page, url, close };
}

const people = (page: Page) => page.getByRole('button', { name: /^Pessoas conectadas/ });
const editor = (page: Page) => page.locator('.block [contenteditable="true"]');

async function openNote(page: Page, text: string) {
  await page.locator('.block', { hasText: text }).dblclick();
  await expect(editor(page)).toBeVisible();
  await editor(page).focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.waitForTimeout(100);
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(100);
}

const body = async (page: Page) =>
  (
    await page
      .locator('.block')
      .first()
      .evaluate((node) => {
        const clone = (node.querySelector('.rt') ?? node).cloneNode(true) as HTMLElement;
        clone.querySelectorAll('.collaboration-carets__caret').forEach((n) => n.remove());
        return [...clone.querySelectorAll('p')].map((p) => p.textContent ?? '').join('\n');
      })
  ).replace(/⁠/g, '');

test('two people write in the same note at once and nothing is lost', async ({ browser }) => {
  const { a, b, close } = await pair(browser, 'Ata da reunião');
  try {
    await expect(people(a)).toBeVisible();
    await openNote(a, 'Ata da reunião');
    await openNote(b, 'Ata da reunião');
    await a.keyboard.press('Enter');
    await a.keyboard.type('linha do dono');
    await expect(editor(b)).toContainText('linha do dono', { timeout: 5_000 });

    await b.keyboard.press('ControlOrMeta+a');
    await b.waitForTimeout(100);
    await b.keyboard.press('ArrowRight');
    await b.waitForTimeout(100);
    await b.keyboard.press('Enter');
    const typing = Promise.all([
      b.keyboard.type('texto da Bruna enquanto o dono escreve', { delay: 60 }),
      (async () => {
        const first = editor(a).locator('p').first();
        const box = (await first.boundingBox())!;
        await first.click({ position: { x: box.width - 2, y: box.height / 2 } });
        await a.waitForTimeout(100);
        await a.keyboard.type(' DONO-SEGUE-DIGITANDO', { delay: 90 });
      })(),
    ]);
    await expect(editor(a)).toContainText('texto da', { timeout: 1_500 });
    await typing;
    for (const page of [a, b]) {
      await expect(editor(page)).toContainText('texto da Bruna enquanto o dono escreve');
      await expect(editor(page)).toContainText('DONO-SEGUE-DIGITANDO');
      await expect(editor(page)).toContainText('linha do dono');
      await expect(editor(page)).toContainText('Ata da reunião DONO-SEGUE-DIGITANDO');
    }
    await expect.poll(() => body(b)).toBe(await body(a));
    await expect(a.locator('.collaboration-carets__label')).toContainText('Bruna');

    const written = await body(a);
    await a.keyboard.press('Escape');
    await b.keyboard.press('Escape');
    await a.waitForTimeout(2_500);
    await expect.poll(() => body(a)).toBe(written);
    await expect.poll(() => body(b)).toBe(written);
    await a.reload();
    await expect(a.locator('.block')).toContainText('texto da Bruna enquanto o dono escreve');
    await expect.poll(() => body(a)).toBe(written);
  } finally {
    await close();
  }
});

test('three people in the same note end up with the same text', async ({ browser }) => {
  const owner = await device(browser),
    second = await device(browser),
    third = await device(browser);
  try {
    await openFresh(owner.page);
    await paste(owner.page, 'Roteiro');
    await signIn(owner.page, uniqueEmail('trio-owner'));
    await owner.page.getByRole('button', { name: 'Assinar Pro', exact: true }).click();
    await expect(owner.page.getByText('Assinatura confirmada')).toBeVisible({ timeout: 15_000 });
    const url = await createLink(owner.page, 'editor');
    await join(second.page, url, 'Bruna');
    await join(third.page, url, 'Caio');
    const pages = [owner.page, second.page, third.page];
    for (const page of pages) await expect(page.locator('.block')).toContainText('Roteiro');
    await people(owner.page).click();
    const panel = owner.page.getByRole('dialog', { name: 'Neste workspace', exact: true });
    await expect(panel).toContainText('Bruna');
    await expect(panel).toContainText('Caio');
    await owner.page.keyboard.press('Escape');
    for (const page of pages) {
      await openNote(page, 'Roteiro');
      await page.keyboard.press('Enter');
    }
    await Promise.all(
      pages.map((page, i) => page.keyboard.type(`[pessoa ${i} escrevendo]`, { delay: 45 })),
    );
    for (const page of pages) {
      for (let i = 0; i < 3; i++)
        await expect(editor(page)).toContainText(`[pessoa ${i} escrevendo]`);
      await expect(editor(page)).toContainText('Roteiro');
    }
    await expect.poll(() => body(second.page)).toBe(await body(owner.page));
    await expect.poll(() => body(third.page)).toBe(await body(owner.page));
  } finally {
    for (const person of [owner, second, third]) await person.context.close();
  }
});

test('edits made while disconnected merge on return', async ({ browser }) => {
  const { a, b, close } = await pair(browser, 'Plano base');
  try {
    await a.waitForTimeout(1_500);
    await b.context().setOffline(true);
    await openNote(b, 'Plano base');
    await b.keyboard.press('Enter');
    await b.keyboard.type('escrito sem internet');
    await b.keyboard.press('Escape');
    await openNote(a, 'Plano base');
    await a.keyboard.press('Enter');
    await a.keyboard.type('escrito pelo dono enquanto isso');
    await a.keyboard.press('Escape');
    await a.waitForTimeout(2_500);
    await b.context().setOffline(false);
    await b.evaluate(() => window.dispatchEvent(new Event('online')));
    for (const page of [a, b]) {
      await expect(page.locator('.block')).toContainText('escrito sem internet', {
        timeout: 30_000,
      });
      await expect(page.locator('.block')).toContainText('escrito pelo dono enquanto isso');
      await expect(page.locator('.block')).toContainText('Plano base');
    }
    await expect.poll(() => body(b)).toBe(await body(a));
  } finally {
    await close();
  }
});

test('each person sees who is here, where they point and what they are moving', async ({
  browser,
}) => {
  const { a, b, close } = await pair(browser, 'Cartão para mover');
  try {
    await people(a).click();
    const panel = a.getByRole('dialog', { name: 'Neste workspace', exact: true });
    await expect(panel).toContainText('Bruna Colaboradora');
    await expect(panel).toContainText('Pode editar');
    await a.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);

    const card = b.locator('.block').first();
    const box = (await card.boundingBox())!;
    await b.mouse.move(box.x + 40, box.y + 20);
    const cursor = a.locator('.presence-cursor');
    await expect(cursor).toContainText('Bruna Colaboradora', { timeout: 5_000 });
    const first = (await cursor.boundingBox())!;
    await b.mouse.move(box.x + 340, box.y + 220, { steps: 5 });
    await expect
      .poll(async () => (await cursor.boundingBox())!.x - first.x, { timeout: 5_000 })
      .toBeGreaterThan(200);

    const mine = a.locator('.block').first();
    const before = (await mine.boundingBox())!;
    await b.mouse.move(box.x + 12, box.y + 12);
    await b.mouse.down();
    await b.mouse.move(box.x + 212, box.y + 162, { steps: 8 });
    await expect(mine).toHaveAttribute('data-remote-move', 'true');
    await expect
      .poll(async () => (await mine.boundingBox())!.x - before.x, { timeout: 3_000 })
      .toBeGreaterThan(150);
    await a.screenshot({ path: test.info().outputPath('presence.png') });
    await b.mouse.up();
    await expect(mine).not.toHaveAttribute('data-remote-move', 'true', { timeout: 5_000 });
    expect((await mine.boundingBox())!.x - before.x).toBeGreaterThan(150);

    await a.mouse.move(700, 400);
    await a.mouse.wheel(2600, 0);
    const edge = a.locator('.presence-edge');
    await b.mouse.move(box.x + 60, box.y + 40);
    await expect(edge).toContainText('Bruna Colaboradora');
    await edge.click();
    await expect(edge).toHaveCount(0);

    await people(a).click();
    await panel.getByRole('button', { name: 'Seguir Bruna Colaboradora', exact: true }).click();
    const following = a.locator('.presence-follow');
    await expect(following).toContainText('Seguindo Bruna Colaboradora');
    const start = (await mine.boundingBox())!;
    await b.mouse.move(700, 400);
    await b.mouse.wheel(300, 200);
    await expect
      .poll(async () => Math.round(start.x - (await mine.boundingBox())!.x), { timeout: 5_000 })
      .toBeGreaterThan(200);
    await a.screenshot({ path: test.info().outputPath('following.png') });
    await a.mouse.wheel(0, 40);
    await expect(following).toHaveCount(0);

    await b.context().close();
    await expect(people(a)).toHaveCount(0);
    await expect(a.locator('.presence-cursor')).toHaveCount(0);
  } finally {
    await close();
  }
});

test('a viewer follows the writing live, is listed as read only and cannot change anything', async ({
  browser,
}) => {
  const owner = await device(browser),
    viewer = await device(browser);
  try {
    await openFresh(owner.page);
    await paste(owner.page, 'Comunicado');
    await signIn(owner.page, uniqueEmail('collab-reader-owner'));
    const url = await createLink(owner.page, 'viewer');
    await openFresh(viewer.page);
    await viewer.page.goto(url);
    const dialog = viewer.page.getByRole('dialog', {
      name: 'Abrir workspace compartilhado',
      exact: true,
    });
    await dialog.getByLabel('Senha do compartilhamento', { exact: true }).fill(password);
    await dialog.getByRole('button', { name: 'Abrir workspace', exact: true }).click();
    const reader = viewer.page.locator('.shared-reader-blocks');
    await expect(reader).toContainText('Comunicado');
    await people(owner.page).click();
    const panel = owner.page.getByRole('dialog', { name: 'Neste workspace', exact: true });
    await expect(panel).toContainText('Visitante');
    await expect(panel).toContainText('Somente leitura');
    await owner.page.keyboard.press('Escape');
    await expect(people(viewer.page)).toBeVisible();

    await openNote(owner.page, 'Comunicado');
    await owner.page.keyboard.press('Enter');
    await owner.page.keyboard.type('atualizado na hora');
    await expect(reader).toContainText('atualizado na hora', { timeout: 5_000 });
    await expect(reader).toContainText('Comunicado');
    await expect(viewer.page.locator('[contenteditable="true"]')).toHaveCount(0);
  } finally {
    await owner.context.close();
    await viewer.context.close();
  }
});

test('code blocks are co-edited and undo only reverts your own typing', async ({ browser }) => {
  const { a, b, close } = await pair(
    browser,
    'const base = 1;\nfunction soma(a, b) {\n  return a + b;\n}',
  );
  try {
    const code = (page: Page) => page.locator('.block .cm-content');
    for (const page of [a, b]) {
      await page.locator('.block').first().dblclick();
      await expect(code(page)).toBeVisible();
      await code(page).focus();
    }
    await a.keyboard.press('ControlOrMeta+a');
    await a.keyboard.press('ArrowLeft');
    await a.keyboard.type('// dono\n');
    await expect(code(b)).toContainText('// dono', { timeout: 5_000 });
    await b.keyboard.press('ControlOrMeta+a');
    await b.keyboard.press('ArrowRight');
    await b.keyboard.type('\n// bruna');
    await expect(code(a)).toContainText('// bruna', { timeout: 5_000 });
    await a.keyboard.press('ControlOrMeta+z');
    await expect(code(a)).not.toContainText('// dono');
    await expect(code(a)).toContainText('// bruna');
    await expect(code(b)).not.toContainText('// dono', { timeout: 5_000 });
    await expect(code(b)).toContainText('// bruna');
    await expect(code(a)).toContainText('return a + b;');
    await expect(code(b)).toContainText('return a + b;');
  } finally {
    await close();
  }
});

const fields = (page: Page, selector: string) =>
  page
    .locator(selector)
    .evaluateAll((nodes) => nodes.map((node) => (node as HTMLInputElement).value));

const caretAt = (page: Page, selector: string, index: number, position: number) =>
  page
    .locator(selector)
    .nth(index)
    .evaluate((node, at) => {
      const input = node as HTMLInputElement;
      input.focus();
      input.setSelectionRange(at, at);
    }, position);

test('two people type in the same checklist item and the same table cell', async ({ browser }) => {
  const { a, b, close } = await pair(browser, 'Quadro');
  try {
    await paste(a, 'Item\tQtd\nbanana\t2');
    await expect(b.locator('.block-table')).toContainText('banana');
    await a.keyboard.press('Escape');
    const cell = '.block-table td input';
    for (const page of [a, b]) {
      await page.locator('.block-table td', { hasText: 'banana' }).dblclick();
      await expect(page.locator(cell).first()).toBeVisible();
    }
    await caretAt(a, cell, 2, 'banana'.length);
    await caretAt(b, cell, 2, 0);
    const marked = '.block-table td[data-peer-field]';
    await expect(a.locator(marked)).toHaveAttribute('data-peer-field', 'Bruna Colaboradora');
    await expect.poll(() => fields(a, `${marked} input`)).toEqual(['banana']);
    await expect.poll(() => fields(b, `${marked} input`)).toEqual(['banana']);
    const theirs = a.locator(`${marked} .presence-field-caret`);
    const field = a.locator(`${marked} input`);
    const offset = async () => (await theirs.boundingBox())!.x - (await field.boundingBox())!.x;
    await expect(theirs).toHaveCount(1);
    const inset = await field.evaluate((input) => {
      const style = getComputedStyle(input);
      return parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
    });
    await expect.poll(async () => Math.abs((await offset()) - inset)).toBeLessThan(2);
    const start = await offset();
    await b.keyboard.press('ArrowRight');
    await b.keyboard.press('ArrowRight');
    await b.keyboard.press('ArrowRight');
    await expect.poll(offset).toBeGreaterThan(start + 10);
    await b.keyboard.press('ArrowLeft');
    await b.keyboard.press('ArrowLeft');
    await b.keyboard.press('ArrowLeft');
    await expect.poll(offset).toBeLessThan(start + 2);
    await Promise.all([
      a.keyboard.type(' prata', { delay: 70 }),
      b.keyboard.type('seis ', { delay: 70 }),
    ]);
    for (const page of [a, b])
      await expect
        .poll(() => fields(page, cell))
        .toEqual(['Item', 'Qtd', 'seis banana prata', '2']);
    await a.keyboard.press('Escape');
    await b.keyboard.press('Escape');
    for (const page of [a, b])
      await expect(page.locator('.block [data-peer-field]')).toHaveCount(0);

    await a.keyboard.press('ControlOrMeta+Shift+k');
    await a.getByRole('option', { name: 'Lista de tarefas' }).click();
    const item = '.checklist-input';
    await a.locator(item).first().fill('leite');
    await a.keyboard.press('Escape');
    const list = b.locator('.block-checklist');
    await expect(list).toContainText('leite');
    await list.dblclick();
    await expect(b.locator(item)).toHaveCount(1);
    await a.locator('.block-checklist').dblclick();
    await expect(a.locator(item)).toHaveCount(1);
    await caretAt(a, item, 0, 'leite'.length);
    await caretAt(b, item, 0, 0);
    await Promise.all([
      a.keyboard.type(' integral', { delay: 70 }),
      b.keyboard.type('2L de ', { delay: 70 }),
    ]);
    for (const page of [a, b])
      await expect.poll(() => fields(page, item)).toEqual(['2L de leite integral']);

    await caretAt(a, item, 0, '2L de leite integral'.length);
    await expect(b.locator('.block-checklist li[data-peer-field]')).toHaveCount(1);
    await a.keyboard.press('Enter');
    await a.keyboard.type('pão');
    await b.locator('.block-checklist input[type="checkbox"]').first().check();
    for (const page of [a, b]) {
      await expect.poll(() => fields(page, item)).toEqual(['2L de leite integral', 'pão']);
      await expect(page.locator('.block-checklist input[type="checkbox"]').first()).toBeChecked();
    }
    await expect(a.locator(item).nth(1)).toBeFocused();
  } finally {
    await close();
  }
});

test('a card being dragged cannot be grabbed by someone else, and its connector follows', async ({
  browser,
}) => {
  const { a, b, close } = await pair(browser, 'Origem');
  try {
    await paste(a, 'Destino');
    const origin = (page: Page) => page.locator('.block', { hasText: 'Origem' });
    const target = (page: Page) => page.locator('.block', { hasText: 'Destino' });
    await expect(target(b)).toBeVisible();
    await a.keyboard.press('Escape');
    const from = (await origin(a).boundingBox())!;
    const to = (await target(a).boundingBox())!;
    await a.getByRole('button', { name: 'Conectar blocos', exact: true }).click();
    await a.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await a.mouse.down();
    await a.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
    await a.mouse.up();
    await a.getByRole('button', { name: 'Selecionar', exact: true }).click();
    const line = a.locator('.connector .connector-line').first();
    await expect(line).toBeAttached();
    await expect(b.locator('.connector .connector-line').first()).toBeAttached();
    await b.waitForTimeout(1_000);

    const before = (await origin(a).boundingBox())!;
    const path = (await line.getAttribute('d'))!;
    const grab = (await origin(b).boundingBox())!;
    await b.mouse.move(grab.x + 10, grab.y + 10);
    await b.mouse.down();
    await b.mouse.move(grab.x - 190, grab.y + 130, { steps: 8 });
    await expect(origin(a)).toHaveAttribute('data-remote-move', 'true');
    await expect.poll(() => line.getAttribute('d')).not.toBe(path);

    const held = (await origin(a).boundingBox())!;
    await a.mouse.move(held.x + 10, held.y + 10);
    await a.mouse.down();
    await a.mouse.move(held.x + 400, held.y - 200, { steps: 8 });
    await a.mouse.up();
    await b.mouse.up();
    for (const page of [a, b])
      await expect
        .poll(async () => Math.round((await origin(page).boundingBox())!.x - before.x))
        .toBeLessThan(-150);
  } finally {
    await close();
  }
});

test('arrows follow people over the same item in the list, gallery and timeline', async ({
  browser,
}) => {
  const { a, b, close } = await pair(browser, 'Plano trimestral');
  try {
    for (const view of ['Lista', 'Galeria', 'Linha do tempo']) {
      for (const page of [a, b]) {
        await page.getByRole('radio', { name: view, exact: true }).click();
        if (view === 'Linha do tempo')
          await page.getByRole('tab', { name: 'Histórico', exact: true }).click();
      }
      const target = b.locator('[data-presence-item]').first();
      await expect(target).toContainText('Plano trimestral');
      await target.hover({ position: { x: 40, y: 15 } });
      const arrow = a.locator('.presence-view-layer [data-peer="Bruna Colaboradora"]');
      await expect(arrow).toBeVisible();
      await expect
        .poll(async () => {
          const item = (await a.locator('[data-presence-item]').first().boundingBox())!;
          const at = (await arrow.boundingBox())!;
          return at.x >= item.x && at.x <= item.x + item.width && at.y >= item.y - 4;
        })
        .toBe(true);
    }
    await b.getByRole('radio', { name: 'Canvas', exact: true }).click();
    await expect(a.locator('.presence-view-layer [data-peer]')).toHaveCount(0);
  } finally {
    await close();
  }
});

test('the owner is told when no seat is left for another person', async ({ browser }) => {
  const { a, url, close } = await pair(browser, 'Vagas');
  const third = await device(browser);
  try {
    await join(third.page, url, 'Caio Terceiro');
    await a.getByRole('button', { name: 'Compartilhar workspace', exact: true }).click();
    const dialog = a.getByRole('dialog', { name: 'Compartilhar workspace', exact: true });
    await expect(dialog).toContainText('As 3 vagas deste workspace estão em uso');
    await dialog.getByRole('button', { name: 'Ver dispositivos', exact: true }).click();
    await expect(a.getByRole('dialog', { name: 'Configurações' })).toBeVisible();
  } finally {
    await third.context.close();
    await close();
  }
});

test('opening a link again says the access already exists instead of asking to join', async ({
  browser,
}) => {
  const { a, b, close } = await pair(browser, 'Já tenho acesso');
  const other = await device(browser);
  try {
    await a.keyboard.press('Escape');
    await a.getByRole('button', { name: 'Compartilhar workspace', exact: true }).click();
    const share = a.getByRole('dialog', { name: 'Compartilhar workspace', exact: true });
    await share.getByLabel('Senha do compartilhamento', { exact: true }).fill(password);
    await share.getByRole('button', { name: 'Criar link', exact: true }).click();
    await expect(share.getByRole('status')).toContainText('Link criado');
    const link = await share
      .getByRole('textbox', { name: 'Link protegido', exact: true })
      .inputValue();

    await b.goto(link);
    const again = b.getByRole('dialog', { name: 'Abrir workspace compartilhado', exact: true });
    await expect(again).toContainText('Você já tem acesso a este workspace neste navegador');
    await expect(again.getByLabel('Senha do compartilhamento', { exact: true })).toHaveCount(0);
    await again.getByRole('button', { name: 'Abrir workspace', exact: true }).click();
    await expect(again).not.toBeVisible();
    await expect(b.locator('.block')).toContainText('Já tenho acesso');

    const email = joinedAs.get(b)!;
    await openFresh(other.page);
    await other.page.goto(link);
    const elsewhere = other.page.getByRole('dialog', {
      name: 'Abrir workspace compartilhado',
      exact: true,
    });
    await elsewhere.getByRole('textbox', { name: 'E-mail', exact: true }).fill(email);
    await elsewhere.getByRole('button', { name: 'Enviar código', exact: true }).click();
    await expect(
      elsewhere.getByRole('status').filter({ hasText: 'Enviamos um código' }),
    ).toBeVisible();
    const mailbox = await other.page.request.get(
      `/api/v1/dev/mailbox?email=${encodeURIComponent(email)}`,
    );
    await elsewhere
      .getByRole('textbox', { name: 'Código de 6 dígitos', exact: true })
      .fill((await mailbox.json()).code);
    await elsewhere.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(elsewhere).toContainText('Sua conta já tem acesso a este workspace');
    await other.page.keyboard.press('Escape');
    await expect(elsewhere).toBeHidden();
    await other.page.getByRole('button', { name: 'Trocar workspace', exact: true }).click();
    const switcher = other.page.getByRole('dialog', { name: 'Workspaces', exact: true });
    await expect(switcher).toContainText('Compartilhados com você');
    await switcher.getByRole('button', { name: 'Abrir o workspace de Pessoa de teste' }).click();
    await elsewhere.getByLabel('Senha do compartilhamento', { exact: true }).fill(password);
    await elsewhere.getByRole('button', { name: 'Abrir workspace', exact: true }).click();
    await expect(elsewhere).not.toBeVisible();
    await expect(other.page.locator('.block')).toContainText('Já tenho acesso');
  } finally {
    await other.context.close();
    await close();
  }
});
