import { z } from 'zod/mini';
export const DEFAULT_SPACE_ID = 'default';
export const spaceIdSchema = z.union([z.literal(DEFAULT_SPACE_ID), z.uuid()]);
export const spaceEntrySchema = z.object({
  id: spaceIdSchema,
  name: z.string().check(z.trim(), z.maxLength(240)),
  createdLocally: z.optional(z.boolean()),
  createdAt: z.int().check(z.nonnegative()),
});
export const spaceCatalogSchema = z
  .object({
    version: z.literal(1),
    activeId: spaceIdSchema,
    spaces: z.array(spaceEntrySchema).check(z.minLength(1), z.maxLength(1000)),
  })
  .check(
    z.superRefine((value, ctx) => {
      if (
        new Set(value.spaces.map((s) => s.id)).size !== value.spaces.length ||
        !value.spaces.some((s) => s.id === value.activeId)
      )
        ctx.addIssue({ code: 'custom', message: 'invalid workspace catalogue' });
    }),
  );
export type SpaceEntry = z.infer<typeof spaceEntrySchema>;
export type SpaceCatalogData = z.infer<typeof spaceCatalogSchema>;
