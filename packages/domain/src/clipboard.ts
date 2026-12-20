import { z } from 'zod/mini';
import { contentSchema, referenceIdsSchema } from './schemas';
import { isUuid, type BlockId } from './ids';
const id = z.pipe(
  z.string().check(z.refine(isUuid)),
  z.transform((value) => value as BlockId),
);
const size = z.number().check(z.positive());
export const clipboardPayloadSchema = z
  .object({
    v: z.literal(1),
    items: z
      .array(
        z.object({
          sourceId: z.optional(id),
          references: z.optional(referenceIdsSchema),
          content: contentSchema,
          dx: z.number(),
          dy: z.number(),
          w: size,
          h: size,
        }),
      )
      .check(z.minLength(1), z.maxLength(500)),
  })
  .check(
    z.refine((payload) => {
      const ids = payload.items.flatMap((item) => (item.sourceId ? [item.sourceId] : []));
      return (
        new Set(ids).size === ids.length &&
        payload.items.every((item) => !item.sourceId || !item.references?.includes(item.sourceId))
      );
    }),
  );
export type ClipboardPayload = z.infer<typeof clipboardPayloadSchema>;
