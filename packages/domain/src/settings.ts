import { z } from 'zod/mini';
import type { BlockId } from './ids';
import { cameraSchema } from './schemas';

const label = z.string().check(z.maxLength(240));
const query = z.string().check(z.maxLength(10000));
const id = z.string().check(z.minLength(1), z.maxLength(128));
const count = (min: number, max: number) => z.int().check(z.gte(min), z.lte(max));
const list = <T extends z.ZodMiniType>(item: T, max: number) =>
  z._default(z.array(item).check(z.maxLength(max)), () => []);
const savedCollectionSchema = z.object({ id, name: label, query });

export const vaultSettingsSchema = z.object({
  spaceName: z._default(label, ''),
  spaceNameUpdatedAt: z._default(z.int().check(z.nonnegative()), 0),
  trashRetentionDays: z._default(count(0, 36500), 30),
  autoLockMinutes: z._default(count(0, 1440), 15),
  recentSearches: list(query, 50),
  bookmarks: list(z.object({ id, name: label, camera: cameraSchema }), 100),
  exampleIds: list(
    z.pipe(
      z.uuid(),
      z.transform((v) => v as BlockId),
    ),
    1000,
  ),
  ocrEnabled: z._default(z.boolean(), true),
  collections: list(savedCollectionSchema, 500),
  organizerPlans: list(z.record(z.string(), z.unknown()), 50),
  prefsUpdatedAt: z._default(z.int().check(z.nonnegative()), 0),
  syncPrefs: z._default(z.boolean(), true),
});

export type VaultSettings = z.infer<typeof vaultSettingsSchema>;
export type SavedCollection = z.infer<typeof savedCollectionSchema>;
