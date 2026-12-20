/// <reference lib="webworker" />
import type * as TransformersModule from '@huggingface/transformers';
import { normalizeVector, VectorIndex } from '@omnory/search';
import { configureModels, modelFetch } from '../semantic/model-fetch';
import { modelsBase } from '../semantic/protocol';
import {
  VISUAL_IMAGE_MODEL,
  VISUAL_MIN_SCORE,
  VISUAL_TEXT_FILE,
  VISUAL_TEXT_MODEL,
  type VisualItem,
  type VisualRequest,
  type VisualResponse,
} from './protocol';

type Vision = {
  processor: (image: unknown) => Promise<unknown>;
  model: ((inputs: unknown) => Promise<{ image_embeds: { data: Float32Array } }>) & {
    dispose(): Promise<unknown>;
  };
};

const scope = self as unknown as DedicatedWorkerGlobalScope;
const post = (message: VisualResponse) => scope.postMessage(message);
const index = new VectorIndex();
const queries: Extract<VisualRequest, { type: 'query' }>[] = [];
const VISION_IDLE = 20_000;
let lib: typeof TransformersModule | null = null;
let base = '';
let pace = 30;
let embedText: ((text: string) => Promise<Float32Array>) | null = null;
let vision: Promise<Vision> | null = null;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let item: VisualItem | null = null;
let busy = false;
const files = new Map<string, { loaded: number; total: number }>();

const progress = (info: { status: string; file?: string; loaded?: number; total?: number }) => {
  if (info.status !== 'progress' || !info.file) return;
  files.set(info.file, { loaded: info.loaded ?? 0, total: info.total ?? 0 });
  let loaded = 0,
    total = 0;
  for (const f of files.values()) {
    loaded += f.loaded;
    total += f.total;
  }
  post({ type: 'progress', loaded, total });
};

function denseWeights(buffer: ArrayBuffer): { weights: Float32Array; rows: number; cols: number } {
  const view = new DataView(buffer);
  const length = Number(view.getBigUint64(0, true));
  if (length <= 0 || length > 1_000_000) throw new Error('invalid projection');
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, length))) as Record<
    string,
    { dtype: string; shape: number[]; data_offsets: [number, number] }
  >;
  const entry = Object.entries(header).find(([key]) => key !== '__metadata__')?.[1];
  if (!entry || entry.dtype !== 'F32' || entry.shape.length !== 2)
    throw new Error('invalid projection');
  const [rows, cols] = entry.shape as [number, number];
  const start = 8 + length + entry.data_offsets[0];
  if (entry.data_offsets[1] - entry.data_offsets[0] !== rows * cols * 4)
    throw new Error('invalid projection');
  return { weights: new Float32Array(buffer.slice(start, start + rows * cols * 4)), rows, cols };
}

async function loadText(): Promise<void> {
  const t = lib!;
  const tokenizer = await t.AutoTokenizer.from_pretrained(VISUAL_TEXT_MODEL, {
    progress_callback: progress,
  });
  const model = await t.AutoModel.from_pretrained(VISUAL_TEXT_MODEL, {
    model_file_name: VISUAL_TEXT_FILE,
    subfolder: 'onnx',
    dtype: 'fp32',
    device: 'wasm',
    progress_callback: progress,
  });
  const response = await modelFetch(
    `${modelsBase(base)}${VISUAL_TEXT_MODEL}/2_Dense/model.safetensors`,
  );
  if (!response.ok) throw new Error('projection missing');
  const { weights, rows, cols } = denseWeights(await response.arrayBuffer());
  embedText = async (text) => {
    const inputs = await tokenizer(text, { truncation: true, max_length: 128 });
    const output = (await model(inputs)) as Record<string, { data: Float32Array; dims: number[] }>;
    const hidden = output['last_hidden_state'] ?? Object.values(output)[0]!;
    const [, tokens = 0, dims = 0] = hidden.dims;
    if (dims !== cols) throw new Error('unexpected model shape');
    const mask = inputs.attention_mask.data as ArrayLike<number | bigint>;
    const pooled = new Float32Array(dims);
    let count = 0;
    for (let i = 0; i < tokens; i++) {
      if (!Number(mask[i])) continue;
      count++;
      for (let j = 0; j < dims; j++) pooled[j]! += hidden.data[i * dims + j]!;
    }
    const projected = new Float32Array(rows);
    for (let r = 0; r < rows; r++) {
      let sum = 0;
      for (let j = 0; j < dims; j++)
        sum += weights[r * cols + j]! * (pooled[j]! / Math.max(1, count));
      projected[r] = sum;
    }
    return normalizeVector(projected);
  };
}

function loadVision(): Promise<Vision> {
  vision ??= (async () => {
    const t = lib!;
    const processor = (await t.AutoProcessor.from_pretrained(VISUAL_IMAGE_MODEL, {
      progress_callback: progress,
    })) as unknown as Vision['processor'];
    const model = (await t.CLIPVisionModelWithProjection.from_pretrained(VISUAL_IMAGE_MODEL, {
      dtype: 'q8',
      device: 'wasm',
      progress_callback: progress,
    })) as unknown as Vision['model'];
    return { processor, model };
  })();
  return vision;
}

function releaseVisionLater(): void {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    const current = vision;
    vision = null;
    void current?.then((v) => v.model.dispose()).catch(() => undefined);
  }, VISION_IDLE);
}

async function embedImage(next: VisualItem): Promise<Float32Array> {
  if (idleTimer) clearTimeout(idleTimer);
  const { processor, model } = await loadVision();
  const image = await lib!.RawImage.fromBlob(new Blob([next.bytes], { type: next.mime }));
  const { image_embeds } = await model(await processor(image));
  return normalizeVector(Float32Array.from(image_embeds.data));
}

async function pump(): Promise<void> {
  if (busy || !embedText) return;
  busy = true;
  try {
    for (;;) {
      const query = queries.shift();
      if (query) {
        const vector = await embedText(query.text);
        post({
          type: 'result',
          id: query.id,
          hits: index.search(vector, query.limit, {
            minScore: VISUAL_MIN_SCORE,
            exclude: new Set(query.exclude),
          }),
        });
        continue;
      }
      const current = item;
      if (!current) break;
      item = null;
      try {
        index.upsert(current.id, await embedImage(current), current.print);
      } catch {
        index.upsert(current.id, new Float32Array(512), current.print);
      }
      post({ type: 'indexed', indexed: index.size });
      releaseVisionLater();
      await new Promise((resolve) => setTimeout(resolve, pace));
      post({ type: 'next' });
    }
  } catch (error) {
    embedText = null;
    post({ type: 'failed', reason: error instanceof Error ? error.message : String(error) });
  } finally {
    busy = false;
  }
}

async function init(root: string): Promise<void> {
  base = root;
  lib = await import('@huggingface/transformers');
  const { env } = lib;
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
  await loadText();
}

scope.onmessage = (event: MessageEvent<VisualRequest>) => {
  const message = event.data;
  switch (message.type) {
    case 'init':
      pace = Math.max(0, Math.min(2000, message.pace));
      init(message.base)
        .then(() => {
          post({ type: 'ready' });
          post({ type: 'next' });
        })
        .catch((error: unknown) =>
          post({ type: 'failed', reason: error instanceof Error ? error.message : String(error) }),
        );
      break;
    case 'index':
      if (index.has(message.item.id, message.item.print)) post({ type: 'next' });
      else {
        item = message.item;
        void pump();
      }
      break;
    case 'skip':
      releaseVisionLater();
      break;
    case 'remove':
      for (const id of message.ids) index.remove(id);
      post({ type: 'indexed', indexed: index.size });
      break;
    case 'clear':
      index.clear();
      queries.length = 0;
      post({ type: 'indexed', indexed: 0 });
      break;
    case 'query':
      queries.length = 0;
      queries.push(message);
      void pump();
      break;
    case 'restore':
      for (const entry of message.entries)
        if (!index.has(entry.id, entry.print)) index.upsert(entry.id, entry.vector, entry.print);
      post({ type: 'indexed', indexed: index.size });
      break;
    case 'snapshot':
      post({ type: 'snapshot', id: message.id, entries: [...index.entries()] });
      break;
  }
};
