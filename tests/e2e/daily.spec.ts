import { expect, test } from '@playwright/test';
import { openFresh, paste, settle } from './helpers';

test('sections group cards and move them together', async ({ page }) => {
  const problems = await openFresh(page);
  await paste(page, 'Ideia dentro da seção');
  const card = page.locator('.block[data-kind=text]');
  await expect(card).toHaveCount(1);
  await settle(page);
  await card.click();
  await page.keyboard.press('s');
  const frame = page.locator('.block[data-kind=frame]');
  await expect(frame).toHaveCount(1);
  await page.getByRole('textbox', { name: 'Nome da seção' }).fill('Sprint');
  await page.keyboard.press('Enter');
  await expect(frame.locator('.frame-title')).toHaveText('Sprint');
  await expect(frame.locator('.frame-count')).toHaveText('1');

  const before = await card.boundingBox();
  const header = await frame.locator('.frame-header').boundingBox();
  await page.mouse.move(header!.x + 20, header!.y + header!.height / 2);
  await page.mouse.down();
  await page.mouse.move(header!.x + 140, header!.y + 90, { steps: 8 });
  await page.mouse.up();
  const after = await card.boundingBox();
  expect(Math.round(after!.x - before!.x)).toBeGreaterThan(60);
  expect(Math.round(after!.y - before!.y)).toBeGreaterThan(40);
  expect(problems).toEqual([]);
});

test('quick capture lands in the inbox section without leaving the canvas', async ({ page }) => {
  const problems = await openFresh(page);
  await page.getByRole('button', { name: 'Captura rápida' }).click();
  const dialog = page.getByRole('dialog', { name: 'Captura rápida' });
  await dialog.getByRole('textbox', { name: 'Captura rápida' }).fill('Comprar café #mercado');
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(dialog).not.toBeVisible();
  await expect(page.locator('.block[data-kind=frame] .frame-title')).toHaveText('Caixa de entrada');
  await expect(page.locator('.block[data-kind=text]')).toContainText('Comprar café');
  expect(problems).toEqual([]);
});

test('tags filter, pins, due dates and agenda work together', async ({ page }) => {
  const problems = await openFresh(page);
  await paste(page, 'Relatório mensal #trabalho');
  await paste(page, 'Lista de compras #casa');
  await expect(page.locator('.block[data-kind=text]')).toHaveCount(2);
  await settle(page);
  await page.keyboard.press('Escape');

  await page
    .locator('.block[data-kind=text]', { hasText: 'Relatório' })
    .getByRole('button', { name: '#trabalho' })
    .click();
  await expect(page.locator('.block[data-dimmed]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Limpar filtros' }).click();
  await expect(page.locator('.block[data-dimmed]')).toHaveCount(0);

  const report = page.locator('.block[data-kind=text]', { hasText: 'Relatório' });
  await report.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Fixar' }).click();
  await expect(report).toHaveAttribute('data-pinned', 'true');

  await report.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Definir data…' }).click();
  const due = page.getByRole('dialog', { name: 'Definir data' });
  await due.getByRole('button', { name: 'Amanhã' }).click();
  await due.getByRole('button', { name: 'Aplicar' }).click();
  await expect(report.locator('.block-due')).toBeVisible();

  await page.getByRole('radio', { name: 'Linha do tempo' }).click();
  await expect(page.getByRole('tab', { name: 'Agenda' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.agenda-card')).toContainText('Relatório mensal');
  expect(problems).toEqual([]);
});

test('wiki links connect notes and appear in the graph', async ({ page }) => {
  const problems = await openFresh(page);
  await paste(page, 'Projeto Atlas');
  await expect(page.locator('.block[data-kind=text]')).toHaveCount(1);
  await settle(page);
  await page.keyboard.press('Escape');
  await page.keyboard.press('t');
  await page.keyboard.type('Ver [[Atlas');
  const option = page.getByRole('option', { name: 'Projeto Atlas' });
  await expect(option).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(page.locator('.ProseMirror .wiki-link')).toHaveText('Projeto Atlas');
  await page.keyboard.press('Escape');
  await expect(page.locator('.block .wiki-link')).toHaveText('Projeto Atlas');

  await page.getByRole('radio', { name: 'Grafo' }).click();
  await expect(page.locator('.graph-node')).toHaveCount(2);
  expect(problems).toEqual([]);
});

test('templates create structured cards', async ({ page }) => {
  const problems = await openFresh(page);
  await page.locator('.canvas').click({ button: 'right', position: { x: 400, y: 300 } });
  await page.getByRole('menuitem', { name: 'Modelos' }).click();
  await page.getByRole('button', { name: /Kanban simples/ }).click();
  await expect(page.locator('.block[data-kind=frame]')).toHaveCount(3);
  await expect(page.locator('.block[data-kind=frame] .frame-title').first()).toHaveText('A fazer');
  expect(problems).toEqual([]);
});

test('graph centers, drags without jumping, pins and opens on double-click', async ({ page }) => {
  const problems = await openFresh(page);
  await paste(page, 'Alfa');
  await settle(page);
  await page.keyboard.press('Escape');
  await page.keyboard.press('t');
  await page.keyboard.type('Beta [[Alfa');
  await page.getByRole('option', { name: 'Alfa', exact: true }).click();
  await page.keyboard.press('Escape');
  await settle(page);

  await page.getByRole('radio', { name: 'Grafo' }).click();
  const nodes = page.locator('.graph-node');
  await expect(nodes).toHaveCount(2);
  await page.waitForTimeout(1500);

  const stage = (await page.locator('.graph-svg').boundingBox())!;
  const node = nodes.first().locator('circle:not(.graph-hit)');
  const box = (await node.boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  expect(cx).toBeGreaterThan(stage.x + stage.width * 0.2);
  expect(cx).toBeLessThan(stage.x + stage.width * 0.8);

  await page.mouse.move(cx + 3, cy + 2);
  await page.mouse.down();
  await page.mouse.move(cx + 12, cy + 8, { steps: 2 });
  const early = (await node.boundingBox())!;
  expect(Math.abs(early.x + early.width / 2 - (cx + 9))).toBeLessThan(4);
  await page.mouse.move(cx + 120, cy + 80, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(800);
  const after = (await node.boundingBox())!;
  expect(Math.abs(after.x + after.width / 2 - (cx + 117))).toBeLessThan(6);
  expect(Math.abs(after.y + after.height / 2 - (cy + 78))).toBeLessThan(6);
  await expect(nodes.first()).toHaveAttribute('data-pinned', 'true');

  await node.dblclick();
  await expect(page.locator('dialog[open]')).toBeVisible();
  expect(problems).toEqual([]);
});
