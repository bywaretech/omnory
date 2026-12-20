import { miniAppDocumentSchema, type CodeContent } from '@omnory/domain';
import { createBackup, readBackup } from './backup';
import { makeBlock, textContent } from '@omnory/test-fixtures';
import { describe, expect, it } from 'vitest';

const data = (text: string) => ({
  blocks: [makeBlock(textContent(text))],
  placements: [],
  connectors: [],
  revisions: [],
  assets: [],
  meta: { settings: { spaceName: text } },
});
describe('workspace bundle', () => {
  it('roundtrips every workspace under one encrypted backup and preserves the legacy single format', async () => {
    const root = data('Trabalho');
    const other = data('Pessoal');
    const id = crypto.randomUUID();
    const archive = await createBackup(
      { ...root, workspaces: [{ id, name: 'Pessoal', data: other }] },
      { password: 'senha do arquivo', kdf: { memoryKiB: 8192, iterations: 1, parallelism: 1 } },
    );
    await expect(readBackup(archive, 'senha errada')).rejects.toThrow();
    const result = await readBackup(archive, 'senha do arquivo');
    expect(result.manifest.formatVersion).toBe(2);
    expect(result.manifest.counts.workspaces).toBe(2);
    expect(result.data.blocks).toEqual(root.blocks);
    expect(result.data.workspaces?.[0]?.data.blocks).toEqual(other.blocks);
    expect((await readBackup(await createBackup(root))).manifest.formatVersion).toBe(1);
  });
  it('rejects nested bundles and unsafe workspace IDs before writing the archive', async () => {
    const root = data('Root');
    await expect(
      createBackup({ ...root, workspaces: [{ id: '../escape', name: 'bad', data: root }] }),
    ).rejects.toThrow();
    await expect(
      createBackup({
        ...root,
        workspaces: [
          { id: crypto.randomUUID(), name: 'nested', data: { ...root, workspaces: [] } },
        ],
      }),
    ).rejects.toThrow();
  });
});

it('preserves a miniapp schema, metadata and user data through encrypted recovery', async () => {
  const content: CodeContent = {
    kind: 'code',
    language: 'json',
    source: JSON.stringify(miniAppDocumentSchema.parse({ rows: [{ hours: 8 }] })),
    filename: 'Horas.json',
    lineNumbers: false,
    miniApp: { id: 'tracker', schemaVersion: 1, title: 'Horas' },
  };
  const original = { ...data('Apps'), blocks: [makeBlock(content)] };
  const bytes = await createBackup(original, {
    password: 'backup seguro',
    kdf: { memoryKiB: 8192, iterations: 1, parallelism: 1 },
  });
  const restored = await readBackup(bytes, 'backup seguro');
  expect(restored.data.blocks[0]?.content).toEqual(content);
});
