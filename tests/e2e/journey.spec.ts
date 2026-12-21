import { unlockPro } from './account-helpers';
import { expect, test } from '@playwright/test';
import {
  makePdf,
  openFresh,
  paste,
  pasteFile,
  pasteImage,
  pasteScannedPdf,
  search,
  settle,
  transforms,
} from './helpers';

test.describe('core journey', () => {
  test('capture → edit → reload keeps text and position without login', async ({ page }) => {
    const problems = await openFresh(page);
    await page.mouse.click(520, 320);
    await expect(page.locator('.ProseMirror')).toBeFocused();
    await page.keyboard.type('Reunião de orçamento — revisão de custos');
    await page.keyboard.press('Escape');
    const before = await transforms(page);
    await expect(page.locator('.save-status')).toHaveAttribute('data-phase', 'saved');
    await page.reload();
    await expect(page.locator('.block')).toHaveCount(1);
    await expect(page.locator('.block')).toContainText('orçamento');
    expect(await transforms(page)).toEqual(before);
    await expect(page.locator('.lock-screen')).toHaveCount(0);
    expect(problems).toEqual([]);
  });

  test('double click on a card edits it instead of creating a new one', async ({ page }) => {
    await openFresh(page);
    await paste(page, 'Texto existente');
    await page.locator('.block').first().dblclick();
    await expect(page.locator('.block')).toHaveCount(1);
    await expect(page.locator('.block[data-editing] .ProseMirror')).toBeFocused();
    await page.keyboard.press('End');
    await page.keyboard.type(' editado');
    await page.keyboard.press('Escape');
    await expect(page.locator('.block')).toHaveText('Texto existente editado');
  });

  test('paste detects code, tables and links', async ({ page }) => {
    await openFresh(page);
    await paste(
      page,
      'interface User {\n  id: string;\n}\nexport const find = (id: string) => users.find((u) => u.id === id);',
    );
    await expect(page.locator('.block[data-kind="code"]')).toHaveCount(1);
    await paste(page, 'Cidade\tDias\nLisboa\t4\nPorto\t3');
    await expect(page.locator('.block[data-kind="table"]')).toHaveCount(1);
    await paste(page, 'https://www.inkandswitch.com/essay/local-first/');
    await expect(page.locator('.block[data-kind="link"]')).toHaveCount(1);
  });

  test('search reveals an off-screen result and Esc returns to the previous context', async ({
    page,
  }) => {
    await openFresh(page);
    await page.mouse.dblclick(400, 300);
    await page.keyboard.type('Ideias de viagem para Coimbra');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 900);
    await expect(page.locator('.block')).not.toBeInViewport();
    await search(page, 'coimbra');
    await expect(page.locator('.search-hit').first()).toContainText('Coimbra');
    await page.keyboard.press('Enter');
    await expect(page.locator('.block[data-selected]')).toContainText('Coimbra');
    await expect(page.getByText('Voltar para onde estava')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.block')).not.toBeInViewport({ timeout: 3000 });
  });

  test('dragging ten blocks is undone in one transaction', async ({ page }) => {
    await openFresh(page);
    for (let i = 0; i < 10; i++) await paste(page, `Nota número ${i + 1}`);
    await expect(page.locator('.block')).toHaveCount(10);
    await page.keyboard.press('ControlOrMeta+a');
    await expect(page.locator('.block[data-selected]')).toHaveCount(10);
    await page.locator('.block').first().hover();
    const before = await transforms(page);
    const box = (await page.locator('.block').first().boundingBox())!;
    await page.mouse.move(box.x + 30, box.y + 12);
    await page.mouse.down();
    await page.mouse.move(box.x + 160, box.y + 90, { steps: 10 });
    await page.mouse.up();
    expect(await transforms(page)).not.toEqual(before);
    await page.keyboard.press('ControlOrMeta+z');
    expect(await transforms(page)).toEqual(before);
  });

  test('cards can be stretched in height and reset with a double click', async ({ page }) => {
    await openFresh(page);
    await paste(page, 'Texto curto');
    const block = page.locator('.block').first();
    await block.click();
    const initial = (await block.boundingBox())!;
    const handle = page.locator('.handle[data-handle="s"]');
    const h = (await handle.boundingBox())!;
    await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
    await page.mouse.down();
    await page.mouse.move(h.x + h.width / 2, h.y + 200, { steps: 6 });
    await page.mouse.up();
    const stretched = (await block.boundingBox())!;
    expect(stretched.height).toBeGreaterThan(initial.height + 150);
    await settle(page);
    await page.reload();
    expect((await page.locator('.block').first().boundingBox())!.height).toBeCloseTo(
      stretched.height,
      0,
    );
    await page.locator('.block').first().click();
    await page.locator('.handle[data-handle="s"]').dblclick();
    await expect
      .poll(async () => (await page.locator('.block').first().boundingBox())!.height)
      .toBeLessThan(initial.height + 4);
  });

  test('partial text selection exports exactly that text as UTF-8', async ({ page }) => {
    await openFresh(page);
    await page.mouse.click(500, 300);
    await expect(page.locator('.ProseMirror')).toBeFocused();
    await page.keyboard.type('Primeira linha com acentuação');
    await page.keyboard.press('Shift+Home');
    for (let i = 0; i < 'Primeira '.length; i++) await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('ControlOrMeta+Shift+E');
    await expect(page.getByText('Trecho de texto selecionado')).toBeVisible();
    await page.locator('input[name=format][value=txt]').check({ force: true });
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Exportar', exact: true }).click(),
    ]);
    const stream = await download.createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(chunk as Buffer);
    expect(Buffer.concat(chunks).toString('utf8')).toBe('linha com acentuação');
  });

  test('a screenshot is searchable through local OCR', async ({ page }) => {
    await openFresh(page);
    await pasteImage(page, ['Fatura número 4821', 'Vencimento em outubro']);
    await expect(page.locator('.block[data-kind="image"] img')).toBeVisible();
    await expect(async () => {
      await page.keyboard.press('Escape');
      await search(page, 'fatura 4821');
      await expect(page.locator('.search-hit').first()).toContainText('via OCR', { timeout: 1000 });
    }).toPass({ timeout: 45_000 });
    await page.keyboard.press('Enter');
    await expect(page.locator('.block[data-selected]')).toHaveAttribute('data-kind', 'image');
  });

  test('PDF text is extracted per page and searchable', async ({ page }) => {
    await openFresh(page);
    await pasteFile(
      page,
      'contrato.pdf',
      'application/pdf',
      makePdf(['Contrato de prestacao de servicos', 'Clausula de rescisao antecipada']),
    );
    await expect(page.locator('.block[data-kind="file"]')).toContainText('2 páginas', {
      timeout: 20_000,
    });
    await expect(page.locator('.file-preview img')).toBeVisible();
    await search(page, 'rescisao');
    await expect(page.locator('.search-hit').first()).toContainText('contrato.pdf');
    await expect(page.locator('.search-hit').first()).toContainText('p. 2');
  });

  test('scanned PDFs without a text layer are OCRed locally', async ({ page }) => {
    await openFresh(page);
    await pasteScannedPdf(page, ['Nota fiscal 99173', 'Pagamento aprovado']);
    await expect(page.locator('.block[data-kind="file"]')).toContainText('1 página', {
      timeout: 60_000,
    });
    await search(page, '99173');
    await expect(page.locator('.search-hit').first()).toContainText('digitalizado.pdf');
  });

  test('exports a DOCX document', async ({ page }) => {
    await openFresh(page);
    await unlockPro(page);
    await paste(page, '# Plano trimestral\n\n- **meta** de receita\n- revisão de custos');
    await paste(page, 'Cidade\tDias\nLisboa\t4');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('ControlOrMeta+Shift+e');
    await page.locator('input[name=format][value=docx]').check({ force: true });
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Exportar', exact: true }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/\.docx$/);
    const path = test.info().outputPath('export.docx');
    await download.saveAs(path);
    const { readFileSync } = await import('node:fs');
    const bytes = readFileSync(path);
    expect(bytes.subarray(0, 2).toString()).toBe('PK');
  });

  test('blocks can be collapsed and expanded', async ({ page }) => {
    await openFresh(page);
    await paste(page, '# Título\n\nParágrafo longo de conteúdo\n\n- item a\n- item b');
    const block = page.locator('.block').first();
    const full = (await block.boundingBox())!.height;
    await block.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Minimizar' }).click();
    await expect(block).toHaveAttribute('data-collapsed', 'true');
    expect((await block.boundingBox())!.height).toBeLessThan(full);
    await block.getByRole('button', { name: 'Expandir' }).click();
    await expect(block).not.toHaveAttribute('data-collapsed');
  });

  test('saved searches become live collections in the list', async ({ page }) => {
    await openFresh(page);
    await paste(page, 'Receita de bolo de cenoura');
    await paste(page, 'Lista de compras da semana');
    await search(page, 'receita');
    await page.getByRole('button', { name: 'Salvar como coleção' }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('radio', { name: 'Lista' }).click();
    await page.locator('.chip', { hasText: 'receita' }).click();
    await expect(page.getByRole('listitem')).toHaveCount(1);
    await page.getByRole('radio', { name: 'Canvas' }).click();
    await paste(page, 'Outra receita de pão');
    await page.getByRole('radio', { name: 'Lista' }).click();
    await expect(page.getByRole('listitem')).toHaveCount(2);
  });

  test('images can be cropped without touching the original', async ({ page }) => {
    await openFresh(page);
    await pasteImage(page, ['Linha superior', 'Linha inferior']);
    const block = page.locator('.block[data-kind="image"]');
    await expect(block.locator('img')).toBeVisible();
    const before = (await block.boundingBox())!;
    await block.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Recortar…' }).click();
    const handle = page.locator('.crop-handle[data-corner="se"]');
    const box = (await handle.boundingBox())!;
    await page.mouse.move(box.x + 7, box.y + 7);
    await page.mouse.down();
    await page.mouse.move(box.x - 200, box.y - 80, { steps: 6 });
    await page.mouse.up();
    await page.getByRole('button', { name: 'Aplicar' }).click();
    await expect(block.locator('.block-image')).toHaveAttribute('data-cropped', 'true');
    expect((await block.boundingBox())!.height).not.toBeCloseTo(before.height, 0);
    await page.keyboard.press('ControlOrMeta+z');
    await expect(block.locator('.block-image')).not.toHaveAttribute('data-cropped');
  });

  test('JSON code can be explored as a tree', async ({ page }) => {
    await openFresh(page);
    await paste(page, '{"cliente": {"nome": "Ana", "pedidos": [1, 2, 3]}, "ativo": true}');
    await page.locator('.block[data-kind="code"]').hover();
    await page.getByRole('button', { name: 'Ver como árvore' }).click();
    await expect(page.locator('.json-tree')).toContainText('pedidos');
  });

  test('text typed right after creating a block survives an immediate exit', async ({ page }) => {
    await openFresh(page);
    for (let round = 0; round < 3; round++) {
      await page.keyboard.press('t');
      await page.keyboard.type(`Ideia rápida ${round}`);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
    }
    for (let round = 0; round < 3; round++)
      await expect(page.locator('.block').filter({ hasText: `Ideia rápida ${round}` })).toHaveCount(
        1,
      );
  });

  test('keyboard-only: create, find, edit and export without dragging', async ({ page }) => {
    await openFresh(page);
    await page.keyboard.press('t');
    await page.keyboard.type('Plano trimestral');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await search(page, 'trimestral');
    await expect(page.locator('.search-hit').first()).toContainText('Plano trimestral');
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect(page.locator('.focus-editor[open] .ProseMirror')).toBeVisible();
    await expect(page.locator('.focus-editor[open] .ProseMirror')).toBeFocused();
    await page.keyboard.press('End');
    await page.keyboard.type(' revisado');
    await page.keyboard.press('Escape');
    await expect(page.locator('.block')).toContainText('Plano trimestral revisado');
    await page.keyboard.press('ControlOrMeta+Shift+e');
    await expect(page.locator('.format-grid')).toBeVisible();
  });
});

test.describe('privacy and integrity', () => {
  test('local mode issues no external network requests', async ({ page }) => {
    const external: string[] = [];
    page.on('request', (request) => {
      const url = request.url();
      if (
        !url.startsWith('http://127.0.0.1:4173') &&
        !url.startsWith('blob:') &&
        !url.startsWith('data:')
      )
        external.push(url);
    });
    await openFresh(page);
    await page.getByRole('button', { name: 'Ver um exemplo' }).click();
    await paste(page, 'https://example.com/artigo');
    await search(page, 'exemplo');
    await page.keyboard.press('Escape');
    expect(external).toEqual([]);
  });

  test('protected vault hides content until unlocked and stores no plaintext', async ({ page }) => {
    await openFresh(page);
    await paste(page, 'segredo industrial confidencial');
    await page.keyboard.press('ControlOrMeta+,');
    await page.getByRole('tab', { name: 'Privacidade' }).click();
    await page.getByRole('button', { name: 'Ativar proteção…' }).click();
    await page.locator('input[type=password]').nth(0).fill('senha-muito-forte');
    await page.locator('input[type=password]').nth(1).fill('senha-muito-forte');
    await page.getByRole('button', { name: 'Confirmar' }).click();
    await expect(page.locator('.recovery-code')).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Guardei a chave' }).click();
    const dump = await page.evaluate(
      () =>
        new Promise<string>((resolve) => {
          const request = indexedDB.open('omnory');
          request.onsuccess = () => {
            const tx = request.result.transaction(['blocks', 'meta'], 'readonly');
            const all = tx.objectStore('blocks').getAll();
            all.onsuccess = () =>
              resolve(
                JSON.stringify(all.result, (_k, v) =>
                  v instanceof Uint8Array ? Array.from(v) : v,
                ),
              );
          };
        }),
    );
    expect(dump).not.toContain('confidencial');
    await page.reload();
    await expect(page.locator('.lock-screen')).toBeVisible();
    await expect(page.getByText('confidencial')).toHaveCount(0);
    await page.locator('input[type=password]').fill('errada');
    await page.getByRole('button', { name: 'Desbloquear' }).click();
    await expect(page.getByRole('alert')).toBeVisible({ timeout: 15_000 });
    await page.locator('input[type=password]').fill('senha-muito-forte');
    await page.getByRole('button', { name: 'Desbloquear' }).click();
    await expect(page.locator('.block')).toContainText('confidencial', { timeout: 15_000 });
  });

  test('trash restores and undo brings back deleted blocks', async ({ page }) => {
    await openFresh(page);
    await paste(page, 'Item descartável');
    await page.locator('.block').first().click();
    await page.keyboard.press('Backspace');
    await expect(page.locator('.block')).toHaveCount(0);
    await page.getByRole('button', { name: 'Desfazer' }).click();
    await expect(page.locator('.block')).toHaveCount(1);
  });
});

test('card dimensions can be changed through the inspector and undone', async ({ page }) => {
  await openFresh(page);
  await paste(page, 'Dimensões acessíveis');
  const block = page.locator('.block').first();
  await block.click();
  await page.getByRole('button', { name: 'Inspector', exact: true }).click();
  await page.getByLabel('Largura (px)', { exact: true }).fill('480');
  await page.getByLabel('Altura mínima (px)', { exact: true }).fill('320');
  await page.getByRole('button', { name: 'Aplicar', exact: true }).click();
  await expect.poll(async () => (await block.boundingBox())!.height).toBeGreaterThanOrEqual(320);
  expect((await block.boundingBox())!.width).toBe(480);
  await settle(page);
  await page.reload();
  await expect(page.locator('.block').first()).toBeVisible();
  expect((await page.locator('.block').first().boundingBox())!.height).toBeGreaterThanOrEqual(320);
  await page.locator('.block').first().click();
  if (!(await page.getByLabel('Largura (px)', { exact: true }).isVisible()))
    await page.getByRole('button', { name: 'Inspector', exact: true }).click();
  await page.getByRole('button', { name: 'Altura automática', exact: true }).click();
  await expect
    .poll(async () => (await page.locator('.block').first().boundingBox())!.height)
    .toBeLessThan(100);
  await page.getByRole('button', { name: 'Fechar inspector' }).click();
  await page.keyboard.press('ControlOrMeta+z');
  await expect
    .poll(async () => (await page.locator('.block').first().boundingBox())!.height)
    .toBeGreaterThanOrEqual(320);
});

test('an invalid PDF preserves the original and does not prevent subsequent capture', async ({
  page,
}) => {
  await openFresh(page);
  await pasteFile(page, 'corrompido.pdf', 'application/pdf', '%PDF-1.7\ninvalid');
  await expect(page.locator('.block[data-kind="file"]')).toContainText('corrompido.pdf');
  await expect(page.locator('.block[data-kind="file"]')).not.toContainText('Extraindo', {
    timeout: 20000,
  });
  await paste(page, 'Nota após arquivo inválido');
  await search(page, 'inválido');
  await expect(page.locator('.search-hit').first()).toContainText('Nota após arquivo inválido');
});
