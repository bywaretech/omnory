import type { QuarantinedRecord } from '@omnory/application';
import {
  type Block,
  blockSchema,
  type Connector,
  connectorSchema,
  isUuid,
  type Placement,
  placementSchema,
} from '@omnory/domain';

interface Validated<T> {
  values: T[];
  quarantined: QuarantinedRecord[];
}

export function validateBlocks(
  records: readonly { id: string; value: unknown }[],
): Validated<Block> {
  const values: Block[] = [];
  const quarantined: QuarantinedRecord[] = [];
  for (const { id, value } of records) {
    const parsed = blockSchema.safeParse(value);
    if (parsed.success) {
      values.push(parsed.data);
      continue;
    }
    const salvaged = salvageBlock(id, value);
    if (salvaged) values.push(salvaged);
    else quarantined.push({ store: 'blocks', id, reason: 'invalid' });
  }
  return { values, quarantined };
}

function salvageBlock(id: string, value: unknown): Block | null {
  if (!isUuid(id) || typeof value !== 'object' || value === null) return null;
  const record = value as Record<string, unknown>;
  const content = record['content'] as Record<string, unknown> | undefined;
  const now = Date.now();
  const num = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : now;
  return {
    id: id as Block['id'],
    content: {
      kind: 'unknown',
      originalKind:
        typeof content?.['kind'] === 'string' ? String(content['kind']).slice(0, 64) : 'unknown',
      raw: JSON.stringify(content ?? value).slice(0, 10_000_000),
    },
    createdAt: num(record['createdAt']),
    updatedAt: num(record['updatedAt']),
    deletedAt: typeof record['deletedAt'] === 'number' ? num(record['deletedAt']) : null,
    locked: true,
    color: null,
  };
}

export function validateWith<T>(
  store: string,
  schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } },
  records: readonly { id: string; value: unknown }[],
): Validated<T> {
  const values: T[] = [];
  const quarantined: QuarantinedRecord[] = [];
  for (const { id, value } of records) {
    const parsed = schema.safeParse(value);
    if (parsed.success) values.push(parsed.data);
    else quarantined.push({ store, id, reason: 'invalid' });
  }
  return { values, quarantined };
}

export const validatePlacements = (
  records: readonly { id: string; value: unknown }[],
): Validated<Placement> => validateWith('placements', placementSchema, records);

export const validateConnectors = (
  records: readonly { id: string; value: unknown }[],
): Validated<Connector> => validateWith('connectors', connectorSchema, records);
