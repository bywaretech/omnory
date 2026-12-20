import { expect, test } from '@playwright/test';
import { openFresh, settle } from './helpers';

test('notepad language changes keep the editor responsive and preserve text', async ({ page }) => {
  const problems = await openFresh(page);
  await page.getByRole('button', { name: 'Miniaplicativos', exact: true }).click();
  await page
    .locator('.miniapp-tile')
    .filter({ has: page.getByText('Notepad', { exact: true }) })
    .click();
  const editor = page.locator('.cm-content');
  await editor.fill('# Minhas notas');
  await page.locator('.code-language').selectOption('markdown');
  await expect(editor).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.type(' atualizado');
  await editor.fill('# Minhas notas\n\nTexto depois da troca');
  await expect(editor).toContainText('Texto depois da troca');
  await page.locator('.code-language').selectOption('javascript');
  await expect(editor).toContainText('Texto depois da troca');
  await page.getByRole('button', { name: 'Concluído', exact: true }).click();
  await settle(page);
  await page.reload();
  await expect(page.locator('.block')).toContainText('Texto depois da troca');
  expect(problems).toEqual([]);
});

test('miniapp can be dragged from its preview and reopened without moving accidentally', async ({
  page,
}) => {
  await openFresh(page);
  await page.getByRole('button', { name: 'Miniaplicativos', exact: true }).click();
  await page
    .locator('.miniapp-tile')
    .filter({ has: page.getByText('Calculadora', { exact: true }) })
    .click();
  await page.getByRole('button', { name: 'Concluído', exact: true }).click();
  const block = page.locator('.block').first();
  const initial = await block.getAttribute('style');
  const box = (await block.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 130, box.y + box.height / 2 + 90, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => block.getAttribute('style')).not.toBe(initial);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await block.getByRole('button', { name: 'Abrir aplicativo ↗' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
});
