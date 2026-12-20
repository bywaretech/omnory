import { MODEL_HASHES } from './model-hashes';
import type { env as TransformersEnv } from '@huggingface/transformers';
import { modelsBase, REMOTE_MODELS, SEMANTIC_BASE, SEMANTIC_CACHE } from './protocol';

/** Informa o tamanho do corpo quando o servidor comprime, para a barra de progresso. */
export async function sizedFetch(input: string | URL, init?: RequestInit): Promise<Response> {
  const response = await fetch(input, init);
  const headers = response.headers;
  if (!response.ok || (headers.has('content-length') && !headers.has('content-encoding')))
    return response;
  const body = await response.arrayBuffer();
  const sized = new Headers(headers);
  sized.delete('content-encoding');
  sized.set('content-length', String(body.byteLength));
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: sized,
  });
}

interface ModelStore {
  get(url: string): Promise<Response | undefined>;
  put(url: string, bytes: ArrayBuffer, type: string): Promise<void>;
  forget(match: (url: string) => boolean): Promise<void>;
}

const DB = 'omnory-models';
const FILES = 'files';

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(FILES);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}

const request = <T>(run: (files: IDBObjectStore) => IDBRequest<T>, write = false): Promise<T> =>
  database().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const transaction = db.transaction(FILES, write ? 'readwrite' : 'readonly');
        const result = run(transaction.objectStore(FILES));
        transaction.oncomplete = () => {
          db.close();
          resolve(result.result);
        };
        transaction.onerror = transaction.onabort = () => {
          db.close();
          reject(transaction.error);
        };
      }),
  );

/** WebViews sem Cache API (como o do macOS) guardam os modelos no IndexedDB. */
const indexedStore: ModelStore = {
  async get(url) {
    const entry: { bytes: ArrayBuffer; type: string } | undefined = await request((files) =>
      files.get(url),
    );
    return entry
      ? new Response(entry.bytes, {
          headers: { 'content-type': entry.type, 'content-length': String(entry.bytes.byteLength) },
        })
      : undefined;
  },
  async put(url, bytes, type) {
    await request((files) => files.put({ bytes, type }, url), true);
  },
  async forget(match) {
    const keys = await request<IDBValidKey[]>((files) => files.getAllKeys());
    for (const key of keys)
      if (match(String(key))) await request((files) => files.delete(key), true);
  },
};

function cacheStore(cache: Cache): ModelStore {
  return {
    get: async (url) => cache.match(url),
    put: async (url, bytes, type) =>
      cache.put(
        url,
        new Response(bytes, {
          headers: { 'content-type': type, 'content-length': String(bytes.byteLength) },
        }),
      ),
    async forget(match) {
      for (const entry of await cache.keys()) if (match(entry.url)) await cache.delete(entry);
    },
  };
}

/** IndexedDB primeiro (é o que o WebView do desktop tem); a Cache API fica de reserva. */
async function openStores(): Promise<ModelStore[]> {
  const stores: ModelStore[] = [];
  if (globalThis.indexedDB) stores.push(indexedStore);
  try {
    if (globalThis.caches) stores.push(cacheStore(await globalThis.caches.open(SEMANTIC_CACHE)));
  } catch {
    /* Cache API indisponível */
  }
  return stores;
}

async function recall(stores: ModelStore[], url: string): Promise<Response | undefined> {
  for (const store of stores) {
    const hit = await store.get(url).catch(() => undefined);
    if (hit) return hit;
  }
  return undefined;
}

async function remember(
  stores: ModelStore[],
  url: string,
  bytes: ArrayBuffer,
  type: string,
): Promise<void> {
  for (const store of stores) {
    try {
      await store.put(url, bytes, type);
      return;
    } catch {
      /* cota ou armazenamento recusado: tenta o próximo */
    }
  }
}

/** Apaga os modelos guardados no aparelho (todos, ou só os que casam). */
export async function forgetModels(match: (url: string) => boolean = () => true): Promise<void> {
  for (const store of await openStores().catch(() => [])) await store.forget(match).catch(() => {});
}

async function sha256(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Modelos de um servidor externo (desktop): só arquivos conhecidos, com o hash conferido antes
 * de entrarem no cache do aparelho. Na web, o service worker já guarda o que a própria origem serve.
 */
export async function modelFetch(input: string | URL, init?: RequestInit): Promise<Response> {
  const url = String(input);
  if (!REMOTE_MODELS || !url.startsWith(REMOTE_MODELS)) return sizedFetch(input, init);
  const expected = MODEL_HASHES[url.slice(REMOTE_MODELS.length)];
  if (!expected) return new Response(null, { status: 404 });
  const stores = await openStores();
  const hit = await recall(stores, url);
  if (hit) return hit;
  let pending = downloads.get(url);
  if (!pending) {
    pending = download(url, expected, stores, init?.signal ?? null).finally(() =>
      downloads.delete(url),
    );
    downloads.set(url, pending);
  }
  const file = await pending;
  if (!file.ok) return new Response(null, { status: file.status });
  return new Response(file.bytes.slice(0), {
    headers: { 'content-type': file.type, 'content-length': String(file.bytes.byteLength) },
  });
}

type Downloaded = { ok: true; bytes: ArrayBuffer; type: string } | { ok: false; status: number };

const downloads = new Map<string, Promise<Downloaded>>();

const IDLE_MS = 15_000;
const ATTEMPTS = 4;

/**
 * Lê o corpo inteiro. Se nenhum dado chegar por IDLE_MS, cancela e continua de onde parou
 * (Range); o hash conferido depois garante que as partes formam o arquivo original.
 */
async function readWhole(url: string, signal: AbortSignal | null): Promise<Downloaded> {
  const chunks: Uint8Array[] = [];
  let received = 0;
  let type = 'application/octet-stream';
  let failures = 0;
  for (;;) {
    const before = received;
    const stalled = new AbortController();
    const abort = () => stalled.abort();
    signal?.addEventListener('abort', abort, { once: true });
    let timer = setTimeout(abort, IDLE_MS);
    try {
      const response = await fetch(url, {
        cache: 'no-store',
        signal: stalled.signal,
        ...(received ? { headers: { Range: `bytes=${received}-` } } : {}),
      });
      if (!response.ok) return { ok: false, status: response.status };
      if (received && response.status !== 206) {
        chunks.length = 0;
        received = 0;
      }
      type = response.headers.get('content-type') ?? type;
      const reader = response.body?.getReader();
      while (reader) {
        const part = await reader.read();
        if (part.done) break;
        chunks.push(part.value);
        received += part.value.byteLength;
        clearTimeout(timer);
        timer = setTimeout(abort, IDLE_MS);
      }
      const bytes = new Uint8Array(received);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
      }
      return { ok: true, bytes: bytes.buffer, type };
    } catch (error) {
      // Só desiste quando as tentativas seguidas não avançam; progresso zera a contagem.
      failures = received > before ? 0 : failures + 1;
      if (signal?.aborted || failures >= ATTEMPTS) throw error;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  }
}

async function download(
  url: string,
  expected: string,
  stores: ModelStore[],
  signal: AbortSignal | null,
): Promise<Downloaded> {
  const file = await readWhole(url, signal);
  if (!file.ok) return file;
  if ((await sha256(file.bytes)) !== expected) throw new Error('model checksum mismatch');
  await remember(stores, url, file.bytes, file.type);
  return file;
}

/** Escolhe de onde a biblioteca lê os modelos: do servidor externo (desktop) ou da própria origem. */
export function configureModels(env: typeof TransformersEnv, base: string): void {
  if (REMOTE_MODELS && base === SEMANTIC_BASE) {
    // Com endereço https a biblioteca só confere a existência dos arquivos no modo remoto.
    env.allowRemoteModels = true;
    env.allowLocalModels = false;
    env.remoteHost = REMOTE_MODELS;
    env.remotePathTemplate = '{model}/';
  } else {
    env.allowRemoteModels = false;
    env.allowLocalModels = true;
    env.localModelPath = modelsBase(base);
  }
  env.useBrowserCache = false;
  env.useWasmCache = false;
  env.fetch = modelFetch;
}
