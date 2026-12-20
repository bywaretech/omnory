declare const brand: unique symbol;
export type Brand<T, B extends string> = T & { readonly [brand]: B };

export type BlockId = Brand<string, 'BlockId'>;
export type AssetId = Brand<string, 'AssetId'>;
export type ConnectorId = Brand<string, 'ConnectorId'>;
export type RevisionId = Brand<string, 'RevisionId'>;
export type GroupId = Brand<string, 'GroupId'>;

type RandomFill = (bytes: Uint8Array<ArrayBuffer>) => Uint8Array<ArrayBuffer>;

const defaultRandom: RandomFill = (bytes) => globalThis.crypto.getRandomValues(bytes);

let lastTimestamp = -1;
let lastCounter = 0;

export function uuidv7(now: number = Date.now(), fill: RandomFill = defaultRandom): string {
  const bytes = fill(new Uint8Array(16));
  let ts = Math.max(0, Math.floor(now));
  if (ts <= lastTimestamp) {
    ts = lastTimestamp;
    lastCounter = (lastCounter + 1) & 0xfff;
  } else {
    lastTimestamp = ts;
    lastCounter = (((bytes[6] ?? 0) << 8) | (bytes[7] ?? 0)) & 0x7ff;
  }
  for (let i = 5; i >= 0; i--) {
    bytes[i] = ts % 256;
    ts = Math.floor(ts / 256);
  }
  bytes[6] = 0x70 | ((lastCounter >> 8) & 0x0f);
  bytes[7] = lastCounter & 0xff;
  bytes[8] = 0x80 | ((bytes[8] ?? 0) & 0x3f);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

export function uuidTimestamp(id: string): number {
  return parseInt(id.replace(/-/g, '').slice(0, 12), 16);
}

export const newBlockId = (): BlockId => uuidv7() as BlockId;
export const newAssetId = (): AssetId => uuidv7() as AssetId;
export const newConnectorId = (): ConnectorId => uuidv7() as ConnectorId;
export const newRevisionId = (): RevisionId => uuidv7() as RevisionId;
export const newGroupId = (): GroupId => uuidv7() as GroupId;
