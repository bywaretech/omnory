import { type Block, contentToPlainText } from '@omnory/domain';
import { useMemo } from 'react';
import { useDoc } from '../../app/services';
import type { Facets } from '../../state/ui';

const TAG_PATTERN = /(?:^|[\s(])#([\p{L}\p{N}_-]{2,32})/gu;
const cache = new WeakMap<Block['content'], readonly string[]>();

export function blockTags(block: Block): readonly string[] {
  const hit = cache.get(block.content);
  if (hit) return hit;
  const content = block.content;
  let text: string;
  if (content.kind === 'image') text = `${content.alt}\n${content.ocr ?? ''}`;
  else if (content.kind === 'file') text = content.name;
  else if (content.kind === 'code' && content.miniApp) text = content.miniApp.title ?? '';
  else text = contentToPlainText(content);
  const found = new Set<string>();
  for (const match of text.slice(0, 200_000).matchAll(TAG_PATTERN)) {
    const tag = match[1]?.toLowerCase();
    if (tag && !/^\d+$/.test(tag)) found.add(tag);
    if (found.size >= 32) break;
  }
  const tags = [...found];
  cache.set(content, tags);
  return tags;
}

export function matchesFacets(block: Block, facets: Facets): boolean {
  if (facets.pinnedOnly && !block.pinned) return false;
  if (facets.color !== null && block.color !== facets.color) return false;
  if (facets.tags.length > 0) {
    const tags = blockTags(block);
    if (!facets.tags.every((tag) => tags.includes(tag))) return false;
  }
  return true;
}

interface TagCount {
  tag: string;
  count: number;
}

function countTags(blocks: Iterable<Block>): TagCount[] {
  const counts = new Map<string, number>();
  for (const block of blocks) {
    if (block.deletedAt !== null) continue;
    for (const tag of blockTags(block)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  return [...counts]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

export function useTagCounts(): TagCount[] {
  const blocks = useDoc((s) => s.blocks);
  return useMemo(() => countTags(blocks.values()), [blocks]);
}
