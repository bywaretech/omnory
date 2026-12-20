import type { BlockId } from './ids';
export const MAX_BLOCK_REFERENCES = 256;
export function remapReferences(
  ids: readonly BlockId[] | undefined,
  copies: ReadonlyMap<BlockId, BlockId>,
): BlockId[] | undefined {
  return ids?.map((id) => copies.get(id) ?? id);
}
