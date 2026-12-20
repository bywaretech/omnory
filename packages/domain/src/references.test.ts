import { expect, it } from 'vitest';
import { makeBlock, textContent } from '@omnory/test-fixtures';
import { newBlockId } from './ids';
import { blockSchema } from './schemas';
import { clipboardPayloadSchema } from './clipboard';
it('validates additive stable reference metadata without requiring it on older blocks', () => {
  const block = makeBlock(textContent('a')),
    to = newBlockId();
  expect(blockSchema.safeParse(block).success).toBe(true);
  expect(blockSchema.parse({ ...block, references: [to] }).references).toEqual([to]);
  for (const references of [
    [block.id],
    [to, to],
    ['not-an-id'],
    Array.from({ length: 257 }, () => newBlockId()),
  ])
    expect(blockSchema.safeParse({ ...block, references }).success).toBe(false);
});
it('validates both legacy clipboard items and new relation metadata without accepting invalid geometry or ambiguous IDs', () => {
  const content = textContent('a'),
    sourceId = newBlockId(),
    to = newBlockId();
  const item = { content, dx: 0, dy: 0, w: 300, h: 100 };
  expect(clipboardPayloadSchema.safeParse({ v: 1, items: [item] }).success).toBe(true);
  expect(
    clipboardPayloadSchema.safeParse({ v: 1, items: [{ ...item, sourceId, references: [to] }] })
      .success,
  ).toBe(true);
  for (const items of [
    [{ ...item, w: Infinity }],
    [{ ...item, h: 0 }],
    [{ ...item, references: [to, to] }],
    [{ ...item, sourceId, references: [sourceId] }],
    [
      { ...item, sourceId },
      { ...item, sourceId },
    ],
  ])
    expect(clipboardPayloadSchema.safeParse({ v: 1, items }).success).toBe(false);
});
