import { fromUtf8, open, seal, toHex, utf8 } from '@omnory/crypto';

export interface StoredBlob {
  data: Blob | Uint8Array;
  sealed?: boolean;
}

export type StoredRecord = { id: string; v: unknown } | { id: string; s: Uint8Array };

export interface RecordCodec {
  readonly sealed: boolean;
  encode(store: string, id: string, value: unknown): StoredRecord;
  decode(store: string, record: StoredRecord): unknown;
  encodeBlob(id: string, data: Blob): Promise<StoredBlob>;
  decodeBlob(id: string, stored: StoredBlob, mime: string): Blob;
  lookupKey(sha256: string): Promise<string>;
}

export const plainCodec: RecordCodec = {
  sealed: false,
  encode: (_store, id, value) => ({ id, v: value }),
  decode: (_store, record) => {
    if (!('v' in record)) throw new Error('sealed record without key');
    return record.v;
  },
  encodeBlob: async (_id, data) => ({
    data: new Uint8Array(await data.arrayBuffer()),
    sealed: false,
  }),
  decodeBlob: (_id, stored, mime) => {
    if (stored.sealed !== false && stored.data instanceof Uint8Array)
      throw new Error('sealed blob without key');
    return new Blob([stored.data as BlobPart], { type: mime });
  },
  lookupKey: async (sha256) => sha256,
};

export function sealedCodec(key: Uint8Array): RecordCodec {
  let hmacKey: CryptoKey | null = null;
  return {
    sealed: true,
    encode: (store, id, value) => ({
      id,
      s: seal(key, utf8(JSON.stringify(value)), `${store}:${id}`),
    }),
    decode: (store, record) => {
      if (!('s' in record)) throw new Error('plain record inside sealed vault');
      return JSON.parse(fromUtf8(open(key, record.s, `${store}:${record.id}`)));
    },
    encodeBlob: async (id, data) => ({
      data: seal(key, new Uint8Array(await data.arrayBuffer()), `asset:${id}`),
      sealed: true,
    }),
    decodeBlob: (id, stored, mime) => {
      if (stored.sealed === false || !(stored.data instanceof Uint8Array))
        throw new Error('plain blob inside sealed vault');
      return new Blob([open(key, stored.data, `asset:${id}`) as BlobPart], { type: mime });
    },
    lookupKey: async (sha256) => {
      hmacKey ??= await globalThis.crypto.subtle.importKey(
        'raw',
        key as BufferSource,
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign'],
      );
      const mac = await globalThis.crypto.subtle.sign(
        'HMAC',
        hmacKey,
        utf8(`asset-lookup:${sha256}`) as BufferSource,
      );
      return toHex(new Uint8Array(mac));
    },
  };
}
