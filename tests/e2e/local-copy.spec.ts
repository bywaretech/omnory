import { expect, test } from '@playwright/test';
import { createKeyring } from '@omnory/crypto';
import { sealedCodec, wrapLocalCopy } from '@omnory/storage';
import { createBackup } from '../../packages/transform/src/backup';
import { makeBlock, makePlacement, textContent } from '@omnory/test-fixtures';
import { openFresh, settle } from './helpers';

test('an independent encrypted copy restores in an empty browser and persists after reloading', async ({
  page,
}) => {
  const block = makeBlock(textContent('Recuperado de arquivo fora do navegador'));
  const { dek, keyring } = await createKeyring('senha da copia local', {
    withRecovery: false,
    params: { memoryKiB: 8192, iterations: 1, parallelism: 1 },
  });
  const bytes = await wrapLocalCopy(
    await createBackup({
      blocks: [block],
      placements: [makePlacement(block, 20, 20)],
      connectors: [],
      revisions: [],
      assets: [],
      meta: {},
    }),
    sealedCodec(dek),
    keyring,
  );
  await openFresh(page);
  await page.getByRole('button', { name: 'Gerenciar cópias e recuperação' }).click();
  await expect(
    page.getByText('Limpar os dados do navegador apaga o workspace local.', { exact: false }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Restaurar backup…' }).click();
  await page
    .getByRole('dialog', { name: 'Restaurar backup', exact: true })
    .locator('input[type=file]')
    .setInputFiles({
      name: 'Omnory-local.omnory',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from(bytes),
    });
  await page
    .getByLabel('Este backup está cifrado. Digite a senha usada ao criá-lo.')
    .fill('senha errada');
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await expect(page.getByText('Senha ou chave incorreta.', { exact: true })).toBeVisible();
  await page
    .getByLabel('Este backup está cifrado. Digite a senha usada ao criá-lo.')
    .fill('senha da copia local');
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await expect(page.getByText('Checksums conferidos', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Restaurar', exact: true }).click();
  await expect(page.locator('.block', { hasText: 'Recuperado de arquivo' })).toBeVisible();
  await settle(page);
  await page.reload();
  await expect(page.locator('.block', { hasText: 'Recuperado de arquivo' })).toBeVisible();
});
