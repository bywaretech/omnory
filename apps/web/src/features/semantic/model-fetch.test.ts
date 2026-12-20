import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MODEL_HASHES } from './model-hashes';

const REMOTE = 'https://models.example.test/models/';
const PATH = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2/config.json';
const bytes = new TextEncoder().encode('conteudo do modelo');

async function load(hash: string) {
  vi.resetModules();
  vi.stubEnv('VITE_OMNORY_MODELS_URL', REMOTE);
  vi.doMock('./model-hashes', () => ({ MODEL_HASHES: { [PATH]: hash } }));
  return import('./model-fetch');
}

const hashOf = (value: Uint8Array) => createHash('sha256').update(value).digest('hex');

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.doUnmock('./model-hashes');
});

describe('modelFetch', () => {
  it('guarda no cache o arquivo cujo hash confere e o reutiliza sem nova rede', async () => {
    const store = new Map<string, Response>();
    vi.stubGlobal('caches', {
      open: async () => ({
        match: async (url: string) => store.get(url)?.clone(),
        put: async (url: string, response: Response) => void store.set(url, response),
      }),
    });
    const network = vi.fn(async () => new Response(bytes));
    vi.stubGlobal('fetch', network);
    const { modelFetch } = await load(hashOf(bytes));

    const first = await modelFetch(`${REMOTE}${PATH}`);
    expect(new Uint8Array(await first.arrayBuffer())).toEqual(bytes);
    const second = await modelFetch(`${REMOTE}${PATH}`);
    expect(new Uint8Array(await second.arrayBuffer())).toEqual(bytes);
    expect(network).toHaveBeenCalledTimes(1);
  });

  it('recusa e não guarda um arquivo adulterado', async () => {
    const put = vi.fn();
    vi.stubGlobal('caches', { open: async () => ({ match: async () => undefined, put }) });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(new TextEncoder().encode('outro conteudo'))),
    );
    const { modelFetch } = await load(hashOf(bytes));
    await expect(modelFetch(`${REMOTE}${PATH}`)).rejects.toThrow('checksum');
    expect(put).not.toHaveBeenCalled();
  });

  it('tenta de novo quando a conexão cai no meio do download', async () => {
    vi.stubGlobal('caches', undefined);
    const network = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('network'))
      .mockImplementation(async () => new Response(bytes));
    vi.stubGlobal('fetch', network);
    const { modelFetch } = await load(hashOf(bytes));
    const response = await modelFetch(`${REMOTE}${PATH}`);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
    expect(network).toHaveBeenCalledTimes(2);
  });

  it('retoma de onde parou quando o servidor trava no meio do arquivo', async () => {
    vi.stubGlobal('caches', undefined);
    const half = Math.floor(bytes.length / 2);
    const broken = () => {
      let sent = false;
      return new ReadableStream<Uint8Array>({
        pull(controller) {
          if (sent) return controller.error(new TypeError('connection reset'));
          sent = true;
          controller.enqueue(bytes.slice(0, half));
        },
      });
    };
    const ranges: (string | null)[] = [];
    const network = vi.fn(async (_url: string, init?: RequestInit) => {
      const range = new Headers(init?.headers).get('range');
      ranges.push(range);
      return range
        ? new Response(bytes.slice(half), { status: 206 })
        : new Response(broken(), { status: 200 });
    });
    vi.stubGlobal('fetch', network);
    const { modelFetch } = await load(hashOf(bytes));
    const response = await modelFetch(`${REMOTE}${PATH}`);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
    expect(ranges).toEqual([null, `bytes=${half}-`]);
  });

  it('não baixa arquivos fora da lista conhecida', async () => {
    const network = vi.fn();
    vi.stubGlobal('fetch', network);
    const { modelFetch } = await load(hashOf(bytes));
    expect((await modelFetch(`${REMOTE}Xenova/outro/modelo.onnx`)).status).toBe(404);
    expect(network).not.toHaveBeenCalled();
  });
});

describe('MODEL_HASHES', () => {
  it('espelha os arquivos fixados em scripts/fetch-semantic-model.mjs', async () => {
    const script = new URL('../../../../../scripts/fetch-semantic-model.mjs', import.meta.url).href;
    const { MODELS } = (await import(/* @vite-ignore */ script)) as {
      MODELS: Record<string, { model: string; files: Record<string, string> }[]>;
    };
    const pinned: Record<string, string> = {};
    for (const group of Object.values(MODELS) as {
      model: string;
      files: Record<string, string>;
    }[][])
      for (const { model, files } of group)
        for (const [file, hash] of Object.entries(files)) pinned[`${model}/${file}`] = hash;
    expect(MODEL_HASHES).toEqual(pinned);
  });
});
