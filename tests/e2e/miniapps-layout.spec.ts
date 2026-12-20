import { expect, test } from '@playwright/test';
import { unlockPro } from './account-helpers';
import { openFresh } from './helpers';
for (const theme of ['light', 'dark'] as const) {
  test(`${theme} miniapps keep their controls inside a narrow workspace`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 840 });
    await page.emulateMedia({ colorScheme: theme });
    const errors = await openFresh(page);
    await unlockPro(page);
    for (const app of ['Code Studio', 'Sheets', 'Calculadora', 'Tracker', 'Criar meu aplicativo']) {
      await page.getByRole('button', { name: 'Miniaplicativos', exact: true }).click();
      await page
        .locator('.miniapp-tile')
        .filter({ has: page.getByText(app, { exact: true }) })
        .click();
      const dialog = page.getByRole('dialog');
      await expect(
        app === 'Criar meu aplicativo'
          ? page.locator('.builder-layout')
          : page.locator('.app-window'),
      ).toBeVisible();
      const bounds = await dialog.boundingBox();
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390);
      expect(bounds!.y).toBeGreaterThanOrEqual(0);
      expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(840);
      expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 2)).toBe(true);
      if (app === 'Code Studio') await expect(page.locator('.studio-explorer')).not.toBeVisible();
      if (app === 'Sheets')
        await expect(
          page.getByRole('textbox', { name: 'Barra de fórmulas', exact: true }),
        ).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(dialog).not.toBeVisible();
    }
    expect(errors).toEqual([]);
  });
}
