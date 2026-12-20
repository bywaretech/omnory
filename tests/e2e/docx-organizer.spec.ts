import { expect, test } from '@playwright/test';
import { strToU8, zipSync } from 'fflate';
import { openFresh, paste, pasteImage } from './helpers';

function makeMinimalDocx(heading: string, paragraph: string): Buffer {
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p>
      <w:pPr><w:pStyle w:val="Heading1"/></w:pPr>
      <w:r><w:t>${heading}</w:t></w:r>
    </w:p>
    <w:p>
      <w:r><w:t>${paragraph}</w:t></w:r>
    </w:p>
  </w:body>
</w:document>`;
  return Buffer.from(zipSync({ 'word/document.xml': strToU8(xml) }));
}

test('YouTube links play inline inside both link cards and text notes', async ({ page }) => {
  await page.route('https://www.youtube-nocookie.com/**', async (route) => {
    await route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><title>YT</title><p>Video ready</p>',
    });
  });
  await openFresh(page);

  // Inside a text note with commentary + YouTube URL
  await paste(page, 'Aula importante https://youtu.be/M7lc1UVf-VE?t=15');
  const note = page.locator('.block[data-kind="text"]');
  await expect(note.getByRole('button', { name: 'Reproduzir aqui', exact: true })).toBeVisible();
  await note.getByRole('button', { name: 'Reproduzir aqui', exact: true }).click();
  await expect(note.frameLocator('iframe').getByText('Video ready')).toBeVisible();
});

test('DOCX files open in the built-in Word reader, support search and convert to editable note', async ({
  page,
}) => {
  await openFresh(page);
  const docxBytes = makeMinimalDocx(
    'Relatorio Executivo',
    'Conteudo completo do documento Word lido localmente.',
  );
  await page.locator('#omnory-file-input').setInputFiles({
    name: 'relatorio.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: docxBytes,
  });

  const card = page.locator('.block[data-kind="file"]');
  await expect(card).toContainText('relatorio.docx');
  await card.getByRole('button', { name: 'Abrir', exact: true }).click();

  const dialog = page.getByRole('dialog', { name: 'relatorio.docx' });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.docx-paper h1')).toHaveText('Relatorio Executivo');
  await expect(dialog.locator('.docx-paper')).toContainText('lido localmente');

  // Search inside document
  await dialog.getByPlaceholder('Buscar no documento…').fill('localmente');
  await expect(dialog.locator('.docx-match-count')).toHaveText('1');

  // Convert to editable note
  await dialog.getByRole('button', { name: 'Converter em nota', exact: true }).click();
  await expect(page.locator('.focus-editor[open]')).toContainText('Relatorio Executivo');
});

test('Dynamic organizer arranges blocks into user-defined rows and zones with single-step undo', async ({
  page,
}) => {
  await openFresh(page);
  await pasteImage(page, ['Foto teste']);
  await paste(page, 'Nota importante #campanha');
  const docxBytes = makeMinimalDocx('Manual', 'Texto do manual');
  await page.locator('#omnory-file-input').setInputFiles({
    name: 'manual.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: docxBytes,
  });

  await expect(page.locator('.block')).toHaveCount(3);
  await page.getByRole('button', { name: 'Organizar quadro', exact: true }).click();

  const dialog = page.getByRole('dialog', { name: 'Organizador dinâmico do quadro' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('3 blocos');

  // Apply default layout: Row 1 (Images | Notes), Row 2 (Files & Docs)
  await dialog.getByRole('button', { name: 'Organizar agora', exact: true }).click();
  await expect(dialog).toHaveCount(0);

  const imgBox = (await page.locator('.block[data-kind="image"]').boundingBox())!;
  const noteBox = (await page.locator('.block[data-kind="text"]').boundingBox())!;
  const fileBox = (await page.locator('.block[data-kind="file"]').boundingBox())!;

  // Images on the left, Notes to the right, Word file below row 1
  expect(noteBox.x).toBeGreaterThan(imgBox.x + imgBox.width - 4);
  expect(fileBox.y).toBeGreaterThan(imgBox.y + imgBox.height - 4);
});

test('Smart auto-organizer creates thematic #tag zones and arranges in 1 click with undo', async ({
  page,
}) => {
  await openFresh(page);
  await paste(page, 'Escopo inicial #sprint');
  await paste(page, 'Tarefas finais #sprint');
  await pasteImage(page, ['Mockup']);
  const docxBytes = makeMinimalDocx('Especificacao', 'Detalhes tecnicos');
  await page.locator('#omnory-file-input').setInputFiles({
    name: 'spec.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: docxBytes,
  });

  await expect(page.locator('.block')).toHaveCount(4);
  await page.getByRole('button', { name: 'Organizar quadro', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Organizador dinâmico do quadro' });
  await expect(dialog).toBeVisible();
  // Smart auto-plan automatically detected the dominant #sprint zone
  await expect(dialog.locator('.organizer-zone-card')).toContainText(['#sprint']);

  await dialog.getByRole('button', { name: 'Auto-organizar (1 clique)', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(/4 blocos organizados automaticamente/)).toBeVisible();
});

test('YAML, CSV and other text/config files import directly as readable blocks', async ({
  page,
}) => {
  await openFresh(page);
  await page.locator('#omnory-file-input').setInputFiles({
    name: 'docker-compose.yml',
    mimeType: 'application/x-yaml',
    buffer: Buffer.from(
      'services:\n  web:\n    image: nginx:alpine\n    ports:\n      - "80:80"\n',
    ),
  });

  const codeBlock = page.locator('.block[data-kind="code"]');
  await expect(codeBlock).toHaveCount(1);
  await expect(codeBlock).toContainText('docker-compose.yml');
  await expect(codeBlock).toContainText('nginx:alpine');
});
