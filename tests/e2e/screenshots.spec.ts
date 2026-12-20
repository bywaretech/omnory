import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { openFresh, paste, search, settle } from './helpers';

test.skip(!process.env['SCREENSHOTS'], 'set SCREENSHOTS=1 to regenerate docs/screenshots');
test.use({ viewport: { width: 1440, height: 860 }, locale: 'en-US', colorScheme: 'light' });

const shot = (page: Page, name: string) =>
  page.screenshot({ path: `docs/screenshots/${name}.png` });

/** Creates a block (it lands at the viewport center) and drags it so its top-left sits at (x, y). */
async function put(page: Page, x: number, y: number, act: () => Promise<void>) {
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await act();
  await page.waitForTimeout(400);
  const block = page.locator('.block[data-selected]').last();
  const box = (await block.boundingBox())!;
  await page.mouse.move(box.x + 6, box.y + 6);
  await page.mouse.down();
  await page.mouse.move(x + 6, y + 6, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(250);
}

async function photo(page: Page) {
  const bytes = readFileSync('tests/e2e/assets/landing-cover.jpg').toString('base64');
  await page.evaluate((content) => {
    const data = new DataTransfer();
    const binary = Uint8Array.from(atob(content), (c) => c.charCodeAt(0));
    data.items.add(new File([binary], 'event-cover.jpg', { type: 'image/jpeg' }));
    window.dispatchPaste(data);
  }, bytes);
}

async function invoice(page: Page) {
  await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(820, 420);
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, 820, 420);
    g.fillStyle = '#1f2937';
    g.font = 'bold 44px Arial';
    g.fillText('Aurora Print Co.', 48, 86);
    g.font = '30px Arial';
    g.fillStyle = '#4b5563';
    g.fillText('Invoice 4821', 48, 150);
    g.fillText('Event posters, 500 units', 48, 210);
    g.fillText('Total: $1,840.00', 48, 270);
    g.fillStyle = '#b91c1c';
    g.font = 'bold 30px Arial';
    g.fillText('Due March 12', 48, 350);
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    const data = new DataTransfer();
    data.items.add(new File([blob], 'invoice-4821.png', { type: 'image/png' }));
    window.dispatchPaste(data);
  });
}

/** A realistic launch-planning board: notes, a table, a scanned invoice, code, a checklist and a link. */
async function board(page: Page) {
  await openFresh(page);
  await put(page, 80, 80, () =>
    paste(
      page,
      '# Spring launch\n\nEverything that must be ready before sign-ups open.\n\n- Pricing page reviewed\n- Two-minute demo video\n- Waitlist notified',
    ),
  );
  await put(page, 440, 80, () =>
    paste(
      page,
      'Channel\tBudget\tOwner\nNewsletter\t1,200\tMaya\nEvents\t3,400\tLeo\nSearch ads\t2,150\tPriya',
    ),
  );
  await put(page, 1000, 80, () => invoice(page));
  await put(page, 80, 330, () =>
    paste(
      page,
      '- [x] Book the venue\n- [x] Finalize the run of show\n- [ ] Send invitations\n- [ ] Sound check',
    ),
  );
  await put(page, 440, 260, () =>
    paste(
      page,
      'export function daysLeft(date: Date, today = new Date()) {\n  const ms = date.getTime() - today.getTime();\n  return Math.max(0, Math.ceil(ms / 86_400_000));\n}',
    ),
  );
  await put(page, 1000, 330, () => photo(page));
  await put(page, 80, 500, () => paste(page, 'https://www.inkandswitch.com/essay/local-first/'));
  await put(page, 440, 450, () =>
    paste(
      page,
      '## Kickoff notes — Feb 3\n\nVenue confirmed for **March 21**. Leo will send the press kit after the demo video is approved.',
    ),
  );
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.locator('.canvas').focus();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+0');
  await page.mouse.move(1400, 790);
  await expect(page.locator('.block[data-selected]')).toHaveCount(0);
  await page.waitForTimeout(900);
  await settle(page);
}

test('readme screenshots', async ({ page }) => {
  test.setTimeout(240_000);
  await board(page);
  await page.waitForTimeout(4_000);
  await shot(page, 'canvas');

  await expect(async () => {
    await page.keyboard.press('Escape');
    await search(page, 'aurora');
    await expect(page.locator('.search-hit').first()).toContainText('OCR', { timeout: 1500 });
  }).toPass({ timeout: 60_000 });
  await page.waitForTimeout(500);
  await shot(page, 'search');
  await page.keyboard.press('Escape');

  await page.getByRole('radio', { name: 'Gallery' }).click();
  await page.waitForTimeout(900);
  await shot(page, 'gallery');
  await page.getByRole('radio', { name: 'Canvas' }).click();
  await page.waitForTimeout(500);

  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('ControlOrMeta+Shift+e');
  await page.locator('input[name=format][value=png]').check({ force: true });
  await page.waitForTimeout(1200);
  await shot(page, 'export');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  await page.keyboard.press('ControlOrMeta+Shift+k');
  await page.waitForTimeout(900);
  await shot(page, 'commands');
  await page.keyboard.press('Escape');

  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForTimeout(600);
  await shot(page, 'canvas-dark');

  await page.keyboard.press('ControlOrMeta+,');
  await page.getByRole('tab', { name: 'Privacy' }).click();
  await page.getByRole('button', { name: 'Enable protection…' }).click();
  await page.locator('input[type=password]').nth(0).fill('a-very-strong-passphrase-2026');
  await page.locator('input[type=password]').nth(1).fill('a-very-strong-passphrase-2026');
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.locator('.recovery-code')).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'I saved the key' }).click();
  await page.waitForTimeout(600);
  await page.reload();
  await expect(page.locator('.lock-screen')).toBeVisible();
  await page.waitForTimeout(600);
  await shot(page, 'vault');
});
