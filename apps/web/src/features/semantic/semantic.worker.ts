/// <reference lib="webworker" />
import { VectorIndex } from '@omnory/search';
import { configureModels } from './model-fetch';
import {
  SEMANTIC_MODEL,
  type SemanticDoc,
  type SemanticRequest,
  type SemanticResponse,
} from './protocol';

type Embed = (texts: string[]) => Promise<Float32Array[]>;

const scope = self as unknown as DedicatedWorkerGlobalScope;
const post = (message: SemanticResponse) => scope.postMessage(message);
const index = new VectorIndex();
const pending = new Map<string, SemanticDoc>();
const queries: Extract<SemanticRequest, { type: 'query' }>[] = [];
let embed: Embed | null = null;
let running = false;
const BATCH = 8;

async function load(base: string): Promise<void> {
  const { env, pipeline } = await import('@huggingface/transformers');
  configureModels(env, base);
  const wasm = env.backends.onnx.wasm;
  if (wasm) {
    wasm.wasmPaths = {
      mjs: `${base}ort/ort-wasm-simd-threaded.asyncify.mjs`,
      wasm: `${base}ort/ort-wasm-simd-threaded.asyncify.wasm`,
    };
    wasm.numThreads = 1;
    wasm.proxy = false;
  }
  const files = new Map<string, { loaded: number; total: number }>();
  const extractor = await pipeline('feature-extraction', SEMANTIC_MODEL, {
    dtype: 'q8',
    device: 'wasm',
    progress_callback: (info: {
      status: string;
      file?: string;
      loaded?: number;
      total?: number;
    }) => {
      if (info.status !== 'progress' || !info.file) return;
      files.set(info.file, { loaded: info.loaded ?? 0, total: info.total ?? 0 });
      let loaded = 0,
        total = 0;
      for (const f of files.values()) {
        loaded += f.loaded;
        total += f.total;
      }
      post({ type: 'progress', loaded, total });
    },
  });
  embed = async (texts) => {
    const output = await extractor(texts, { pooling: 'mean', normalize: true });
    const [rows = 0, dims = 0] = output.dims as number[];
    const data = output.data as Float32Array;
    return Array.from({ length: rows }, (_, i) => data.slice(i * dims, (i + 1) * dims));
  };
}

async function pump(): Promise<void> {
  const run = embed;
  if (running || !run) return;
  running = true;
  try {
    while (queries.length > 0 || pending.size > 0) {
      const query = queries.shift();
      if (query) {
        const [vector] = await run([query.text]);
        const hits = vector
          ? index.search(vector, query.limit, { exclude: new Set(query.exclude) })
          : [];
        post({ type: 'result', id: query.id, hits });
        continue;
      }
      const batch = [...pending.values()].slice(0, BATCH);
      for (const doc of batch) pending.delete(doc.id);
      const vectors = await run(batch.map((d) => d.text));
      batch.forEach((doc, i) => {
        const vector = vectors[i];
        if (vector && !pending.has(doc.id)) index.upsert(doc.id, vector, doc.print);
      });
      post({ type: 'indexed', indexed: index.size, pending: pending.size });
    }
  } catch (error) {
    embed = null;
    post({ type: 'failed', reason: error instanceof Error ? error.message : String(error) });
  } finally {
    running = false;
  }
}

scope.onmessage = (event: MessageEvent<SemanticRequest>) => {
  const message = event.data;
  switch (message.type) {
    case 'init':
      load(message.base)
        .then(() => {
          post({ type: 'ready' });
          return pump();
        })
        .catch((error: unknown) =>
          post({ type: 'failed', reason: error instanceof Error ? error.message : String(error) }),
        );
      break;
    case 'upsert':
      for (const doc of message.docs) if (!index.has(doc.id, doc.print)) pending.set(doc.id, doc);
      post({ type: 'indexed', indexed: index.size, pending: pending.size });
      void pump();
      break;
    case 'remove':
      for (const id of message.ids) {
        pending.delete(id);
        index.remove(id);
      }
      post({ type: 'indexed', indexed: index.size, pending: pending.size });
      break;
    case 'clear':
      pending.clear();
      queries.length = 0;
      index.clear();
      post({ type: 'indexed', indexed: 0, pending: 0 });
      break;
    case 'restore':
      for (const entry of message.entries) {
        try {
          if (!index.has(entry.id, entry.print)) index.upsert(entry.id, entry.vector, entry.print);
        } catch {
          index.clear();
          break;
        }
      }
      post({ type: 'indexed', indexed: index.size, pending: pending.size });
      break;
    case 'snapshot':
      post({ type: 'snapshot', id: message.id, entries: [...index.entries()] });
      break;
    case 'query':
      queries.length = 0;
      queries.push(message);
      void pump();
      break;
  }
};
