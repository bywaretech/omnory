import { type AssetId, assetIdsOf, type Block, type BlockId, contentTitle } from '@omnory/domain';
import type { AppServices } from '../../app/services';

export interface BrokenBlock {
  id: BlockId;
  title: string;
  kind: Block['content']['kind'];
  previewOnly: boolean;
}

export interface IntegrityReport {
  assets: number;
  orphans: AssetId[];
  broken: BrokenBlock[];
}

export async function scanIntegrity(
  services: AppServices,
  signal?: AbortSignal,
): Promise<IntegrityReport> {
  const { repository } = services;
  await services.persistence.flush();
  const metas = await repository.listAssets();
  const readable = new Set<string>();
  for (const meta of metas) {
    signal?.throwIfAborted();
    if (await repository.getAsset(meta.id).catch(() => null)) readable.add(meta.id);
  }
  const used = new Set<string>();
  const broken: BrokenBlock[] = [];
  for (const block of services.store.getState().blocks.values()) {
    signal?.throwIfAborted();
    const ids = assetIdsOf(block.content);
    for (const id of ids) used.add(id);
    const lost = ids.filter((id) => !readable.has(id));
    if (lost.length) {
      const main = 'assetId' in block.content ? block.content.assetId : null;
      broken.push({
        id: block.id,
        title: contentTitle(block.content),
        kind: block.content.kind,
        previewOnly: main !== null && !lost.includes(main),
      });
    }
    for (const revision of await repository.listRevisions(block.id))
      for (const id of assetIdsOf(revision.content)) used.add(id);
  }
  return {
    assets: metas.length,
    orphans: metas.filter((meta) => !used.has(meta.id)).map((meta) => meta.id),
    broken,
  };
}

export async function repairAutomatically(
  services: AppServices,
  report: IntegrityReport,
): Promise<number> {
  let fixed = 0;
  for (const item of report.broken) {
    if (!item.previewOnly) continue;
    const block = services.store.getState().blocks.get(item.id);
    if (block?.content.kind !== 'file') continue;
    services.commands.updateContent(item.id, { ...block.content, preview: null });
    fixed++;
  }
  await services.persistence.flush();
  if (report.orphans.length) await services.repository.deleteAssets(report.orphans);
  return fixed + report.orphans.length;
}

export async function replaceAsset(services: AppServices, id: BlockId, file: File) {
  const block = services.store.getState().blocks.get(id);
  if (!block || (block.content.kind !== 'image' && block.content.kind !== 'file'))
    throw new Error('unsupported');
  const imported = await services.assets.importFile(file);
  if (imported.kind === 'image' && block.content.kind === 'image') {
    services.commands.updateContent(id, {
      ...block.content,
      assetId: imported.assetId,
      mime: imported.mime,
      width: imported.width,
      height: imported.height,
      ocr: null,
    });
  } else if (imported.kind === 'file' && block.content.kind === 'file') {
    services.commands.updateContent(id, {
      ...block.content,
      assetId: imported.assetId,
      mime: imported.mime,
      size: imported.size,
      sha256: imported.sha256,
      text: null,
      preview: null,
    });
  } else throw new Error('kind');
  await services.persistence.flush();
}
