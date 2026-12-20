import { expect, type Page, test } from '@playwright/test';
import { openFresh } from './helpers';

test.skip(!process.env['OMNORY_PERF'], 'set OMNORY_PERF=1 to run the performance probe');
test.describe.configure({ mode: 'serial' });

const COUNT = Number(process.env['OMNORY_PERF_BLOCKS'] ?? 3000);

async function seed(page: Page, count: number) {
  await page.evaluate(async (total) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('omnory');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction(['blocks', 'placements'], 'readwrite');
    const columns = Math.ceil(Math.sqrt(total));
    for (let i = 0; i < total; i++) {
      const id = crypto.randomUUID();
      const text = `Nota ${i} — reunião de planejamento, orçamento e próximos passos da equipe`;
      tx.objectStore('blocks').put({
        id,
        v: {
          id,
          content: {
            kind: 'text',
            doc: {
              type: 'doc',
              content: [
                { type: 'paragraph', content: [{ type: 'text', text }] },
                { type: 'paragraph', content: [{ type: 'text', text: `Detalhe ${i * 7}` }] },
              ],
            },
          },
          createdAt: 1_700_000_000_000 + i,
          updatedAt: 1_700_000_000_000 + i,
          deletedAt: null,
          locked: false,
          color: null,
        },
      });
      tx.objectStore('placements').put({
        id,
        v: {
          id,
          view: 'canvas',
          x: (i % columns) * 360,
          y: Math.floor(i / columns) * 160,
          w: 320,
          h: 120,
          z: i + 1,
          group: null,
          autoHeight: true,
          minH: null,
          collapsed: false,
        },
      });
    }
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, count);
}

async function frames(page: Page, action: string, steps: number) {
  return page.evaluate(
    async ({ action, steps }) => {
      const canvas = document.querySelector<HTMLElement>('.canvas')!;
      const rect = canvas.getBoundingClientRect();
      const long: number[] = [];
      const observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) long.push(entry.duration);
      });
      observer.observe({ type: 'longtask', buffered: false });
      const times: number[] = [];
      let last = performance.now();
      for (let i = 0; i < steps; i++) {
        const init: WheelEventInit = {
          bubbles: true,
          cancelable: true,
          clientX: rect.left + rect.width / 2,
          clientY: rect.top + rect.height / 2,
          deltaX: action === 'pan' ? 40 : 0,
          deltaY: action === 'pan' ? 25 : i < steps / 2 ? 30 : -30,
          ctrlKey: action === 'zoom',
        };
        canvas.dispatchEvent(new WheelEvent('wheel', init));
        await new Promise((r) => requestAnimationFrame(() => r(null)));
        const now = performance.now();
        times.push(now - last);
        last = now;
      }
      await new Promise((r) => setTimeout(r, 200));
      observer.disconnect();
      times.sort((a, b) => a - b);
      const pct = (p: number) => Math.round(times[Math.floor((times.length - 1) * p)]! * 10) / 10;
      return {
        p50: pct(0.5),
        p95: pct(0.95),
        max: pct(1),
        longTasks: long.length,
        longest: Math.round(Math.max(0, ...long)),
      };
    },
    { action, steps },
  );
}

test(`canvas stays fluid with ${COUNT} blocks`, async ({ page }) => {
  test.setTimeout(90_000);
  await openFresh(page);
  await seed(page, COUNT);
  const started = Date.now();
  await page.reload();
  await expect(page.locator('.block').first()).toBeVisible({ timeout: 60_000 });
  const load = Date.now() - started;
  const rendered = await page.locator('.block').count();
  const heap = await page.evaluate(() =>
    Math.round(
      ((performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ??
        0) / 1_048_576,
    ),
  );
  const point = await page.evaluate(() => {
    const canvas = document.querySelector('.canvas')!.getBoundingClientRect();
    const x = canvas.left + canvas.width / 2;
    const y = canvas.top + canvas.height / 2;
    const target = document.elementsFromPoint(x, y).find((el) => el.closest('.block'));
    const rect = (target?.closest('.block') ??
      document.querySelector('.block'))!.getBoundingClientRect();
    return {
      x: rect.left + Math.min(40, rect.width / 2),
      y: rect.top + Math.min(30, rect.height / 2),
    };
  });
  await page.mouse.dblclick(point.x, point.y);
  const editor = page.locator('[data-editing="true"] [contenteditable="true"]').first();
  await expect(editor).toBeVisible();
  const typing = await page.evaluate(async () => {
    const target = document.activeElement as HTMLElement;
    const samples: number[] = [];
    for (let i = 0; i < 40; i++) {
      const start = performance.now();
      document.execCommand('insertText', false, 'a');
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
      samples.push(performance.now() - start);
    }
    samples.sort((a, b) => a - b);
    return {
      focused: target.isContentEditable,
      p50: Math.round(samples[20]! * 10) / 10,
      p95: Math.round(samples[38]! * 10) / 10,
    };
  });
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  const pan = await frames(page, 'pan', 90);
  const profilePath = process.env['OMNORY_PERF_PROFILE'];
  const cdp = profilePath ? await page.context().newCDPSession(page) : null;
  if (cdp) {
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
    await cdp.send('Profiler.start');
  }
  const zoom = await frames(page, 'zoom', 90);
  if (cdp) {
    const { profile } = await cdp.send('Profiler.stop');
    const { writeFileSync } = await import('node:fs');
    writeFileSync(profilePath!, JSON.stringify(profile));
  }
  const report = { blocks: COUNT, load, rendered, heapMB: heap, pan, zoom, typing };
  console.log(`PERF ${JSON.stringify(report)}`);
  test.info().annotations.push({ type: 'perf', description: JSON.stringify(report) });
});
