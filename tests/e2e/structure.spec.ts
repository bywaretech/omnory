import { expect, test, type Page } from '@playwright/test';
import { openFresh, paste, settle } from './helpers';

async function originalSource(page: Page, id: string) {
  await expect(page.locator('.save-status')).toHaveAttribute('data-phase', /^(saved|idle)$/);
  return page.evaluate(
    (id) =>
      new Promise<string>((resolve, reject) => {
        const request = indexedDB.open('omnory');
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const record = db.transaction('blocks').objectStore('blocks').get(id);
          record.onsuccess = () => {
            db.close();
            resolve(record.result.v.content.source);
          };
          record.onerror = () => {
            db.close();
            reject(record.error);
          };
        };
      }),
    id,
  );
}
async function transform(page: Page) {
  await page.locator('.block[data-kind=code]').first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Transformar…', exact: true }).click();
  return page.getByRole('dialog', { name: 'Transformar', exact: true });
}

test('YAML tree keeps aliases inert and formatting creates a reversible derivation with the source intact', async ({
  page,
}) => {
  const errors = await openFresh(page);
  const source = '# projeto\nname: Omnory\nbase: &base {version: 1, self: *base}\ncopy: *base\n';
  await paste(page, source);
  const id = (await page.locator('.block[data-kind=code]').getAttribute('data-block-id'))!;
  await page.getByRole('button', { name: 'Ver como árvore', exact: true }).click();
  await expect(page.locator('.structure-tree')).toContainText('*base');
  await expect(page.locator('.structure-tree')).toContainText('version');
  const summary = page.locator('.structure-tree summary').filter({ hasText: 'base &base' });
  await summary.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.structure-tree')).not.toContainText('version');
  await page.keyboard.press('Enter');
  await expect(page.locator('.structure-tree')).toContainText('version');
  expect(await originalSource(page, id)).toBe(source);
  await page.getByRole('button', { name: 'Ver código', exact: true }).click();
  const dialog = await transform(page);
  await dialog.getByRole('button', { name: 'Validar YAML', exact: true }).click();
  await expect(dialog).toContainText('Válido');
  await dialog.getByRole('button', { name: 'Formatar YAML', exact: true }).click();
  await expect(dialog).toContainText('A formatação pode normalizar');
  await expect(dialog.locator('.side-by-side')).toContainText('# projeto');
  await page.setViewportSize({ width: 390, height: 844 });
  const operation = dialog.getByRole('combobox', { name: 'Operação', exact: true });
  await expect(operation).toBeVisible();
  await operation.selectOption('validateYaml');
  await expect(dialog.getByRole('button', { name: 'Aplicar', exact: true })).toBeDisabled();
  await operation.selectOption('formatYaml');
  const apply = dialog.getByRole('button', { name: 'Aplicar', exact: true });
  await expect(apply).toBeInViewport();
  if (process.env['SCREENSHOTS'] && test.info().project.name === 'chromium')
    await page.screenshot({ path: 'test-results/screenshots/29-formatar-yaml-390.png' });
  await apply.click();
  await expect(page.locator('.block[data-kind=code]')).toHaveCount(2);
  expect(await originalSource(page, id)).toBe(source);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.locator('.block[data-kind=code]')).toHaveCount(1);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(page.locator('.block[data-kind=code]')).toHaveCount(2);
  await settle(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.reload();
  await expect(page.locator('.block[data-kind=code]')).toHaveCount(2);
  expect(await originalSource(page, id)).toBe(source);
  expect(errors).toEqual([]);
});

test('XML tree displays ordered text and attributes without executing markup or loading external resources', async ({
  page,
}) => {
  const errors = await openFresh(page);
  const external: string[] = [];
  page.on('request', (r) => {
    if (!r.url().startsWith('http://127.0.0.1:4173') && !/^(blob:|data:)/.test(r.url()))
      external.push(r.url());
  });
  const source =
    '<?xml version="1.0"?>\n<catalog xmlns:x="urn:test"><x:item id="42">Olá <b>mundo</b> !<![CDATA[<script>alert(1)</script>]]></x:item><image src="https://example.com/track"/></catalog>\n';
  await paste(page, source);
  const id = (await page.locator('.block[data-kind=code]').getAttribute('data-block-id'))!;
  await page.getByRole('button', { name: 'Ver como árvore', exact: true }).click();
  await expect(page.locator('.structure-tree')).toContainText('@id');
  await expect(page.locator('.structure-tree')).toContainText('<script>alert(1)</script>');
  await expect(page.locator('.structure-tree img')).toHaveCount(0);
  if (process.env['SCREENSHOTS'] && test.info().project.name === 'chromium')
    await page.screenshot({ path: 'test-results/screenshots/28-arvore-xml.png' });
  const dialog = await transform(page);
  await dialog.getByRole('button', { name: 'Validar XML', exact: true }).click();
  await expect(dialog).toContainText('Válido');
  await dialog.getByRole('button', { name: 'Formatar XML', exact: true }).click();
  await expect(dialog).toContainText('A formatação pode normalizar');
  await dialog.getByRole('button', { name: 'Aplicar', exact: true }).click();
  await expect(page.locator('.block[data-kind=code]')).toHaveCount(2);
  expect(await originalSource(page, id)).toBe(source);
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});

test('XML entity declarations fail explicitly and leave editable original code without network requests', async ({
  page,
}) => {
  const errors = await openFresh(page);
  const external: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('example.com')) external.push(r.url());
  });
  const source = '<!DOCTYPE root SYSTEM "https://example.com/private"><root>&secret;</root>\n';
  await paste(page, source);
  const id = (await page.locator('.block[data-kind=code]').getAttribute('data-block-id'))!;
  await page.getByRole('button', { name: 'Ver como árvore', exact: true }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'DTDs e entidades declaradas' }),
  ).toBeVisible();
  await expect(page.locator('.code-view')).toContainText('&secret;');
  expect(await originalSource(page, id)).toBe(source);
  const dialog = await transform(page);
  await dialog.getByRole('button', { name: 'Validar XML', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Aplicar', exact: true })).toBeDisabled();
  await expect(dialog).toContainText('Entidades XML');
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});

test('invalid YAML is reported without erasing the original or blocking editing', async ({
  page,
}) => {
  const errors = await openFresh(page);
  const source = 'name: config\ncommand: !execute alert(1)\n';
  await paste(page, source);
  const id = (await page.locator('.block[data-kind=code]').getAttribute('data-block-id'))!;
  await page.getByRole('button', { name: 'Ver como árvore', exact: true }).click();
  await expect(page.locator('.structure-error')).toContainText('Não foi possível interpretar');
  expect(await originalSource(page, id)).toBe(source);
  await page.locator('.block[data-kind=code]').dblclick();
  await expect(page.locator('.cm-content')).toBeVisible();
  await expect(page.locator('.cm-content')).toContainText('!execute');
  expect(errors).toEqual([]);
});

test('wide trees load children incrementally and deeply nested JSON keeps its original code accessible', async ({
  page,
}) => {
  const errors = await openFresh(page);
  await paste(
    page,
    JSON.stringify(Object.fromEntries(Array.from({ length: 150 }, (_, i) => [`item${i}`, i]))),
  );
  await page.getByRole('button', { name: 'Ver como árvore', exact: true }).click();
  await expect(page.locator('.structure-tree .json-row')).toHaveCount(100);
  await page.getByRole('button', { name: 'Mostrar mais 50', exact: true }).click();
  await expect(page.locator('.structure-tree .json-row')).toHaveCount(150);
  await page.locator('.block[data-kind=code]').dblclick();
  const editor = page.locator('.cm-content');
  await editor.focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText('['.repeat(60) + '0' + ']'.repeat(60));
  await page.keyboard.press('Escape');
  await expect(page.locator('.structure-error')).toContainText('48 níveis');
  await expect(page.locator('.code-view')).toContainText('[[[[');
  expect(errors).toEqual([]);
});
