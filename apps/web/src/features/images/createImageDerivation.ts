import { persistCreation, placementRect } from '@omnory/application';
import { type BlockId, DomainError } from '@omnory/domain';
import { imageResultName, imageTransformPlan, type ImageTransformOptions } from '@omnory/transform';
import type { AppServices } from '../../app/services';

export async function createImageDerivation(
  services: AppServices,
  sourceId: BlockId,
  blob: Blob,
  raw: ImageTransformOptions,
  signal: AbortSignal,
): Promise<BlockId> {
  const options = imageTransformPlan(raw);
  signal.throwIfAborted();
  const source = services.store.getState().blocks.get(sourceId);
  if (services.isClosed || !source || source.deletedAt !== null || source.content.kind !== 'image')
    throw new DomainError('transform.invalidInput');
  if (blob.type !== options.mime) throw new DomainError('file.unsupported');
  const name = imageResultName(source.content.name, options);
  const asset = await services.assets.prepareDerived(blob, name);
  signal.throwIfAborted();
  const position = services.store.getState().placements.get(sourceId);
  const rect = position ? placementRect(position) : { x: 0, y: 0, w: 320, h: 200 };
  const snapshot = services.commands.prepareMany(
    [
      {
        content: {
          kind: 'image',
          assetId: asset.meta.id,
          name,
          mime: options.mime,
          width: options.width,
          height: options.height,
          alt: source.content.alt,
          crop: null,
          ocr: null,
        },
      },
    ],
    { anchor: { x: rect.x + rect.w + 48, y: rect.y }, avoidCollisions: true },
  );
  const ids = await persistCreation(services, snapshot, [asset], signal);
  return ids[0]!;
}
