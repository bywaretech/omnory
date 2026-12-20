import { expect, test } from '@playwright/test';
import { openFresh, settle } from './helpers';

test('welcome, guided tour and self-completing checklist', async ({ page }) => {
  const problems = await openFresh(page);
  await page.getByRole('button', { name: 'Fazer o tour guiado' }).click();

  const welcome = page.getByRole('dialog', { name: /quadro infinito para tudo/ });
  await expect(welcome).toBeVisible();
  await welcome.getByRole('button', { name: /Fazer o tour guiado/ }).click();

  const tour = page.getByRole('dialog', { name: 'Seu quadro infinito' });
  await expect(tour).toBeVisible();
  await expect(page.locator('.onb-hole')).toBeVisible();
  for (let i = 0; i < 6; i++)
    await page.locator('.onb-coach').getByRole('button', { name: 'Próximo' }).click();
  await expect(page.getByRole('heading', { name: 'Seus dados são seus' })).toBeVisible();
  await page.getByRole('button', { name: 'Praticar agora' }).click();

  const checklist = page.getByRole('region', { name: 'Primeiros passos' });
  await expect(checklist).toBeVisible();
  await expect(checklist).toContainText('0 de 10');

  const write = checklist.locator('li', { hasText: 'Escreva sua primeira nota' });
  await write.getByRole('button', { name: 'Fazer' }).click();
  await page.keyboard.type('Minha nota');
  await page.keyboard.press('Escape');
  await settle(page);
  await expect(write).toHaveAttribute('data-done', 'true');

  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.press('Escape');
  await expect(checklist).toContainText('2 de 10');

  await checklist.getByRole('button', { name: 'Recolher primeiros passos' }).click();
  await expect(page.getByRole('button', { name: 'Abrir primeiros passos' })).toContainText('2/10');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Abrir primeiros passos' })).toBeVisible();
  expect(problems).toEqual([]);
});
