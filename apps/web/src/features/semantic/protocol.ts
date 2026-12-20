import type { SemanticHit } from '@omnory/search';

export const SEMANTIC_MODEL = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';
export const SEMANTIC_BASE = '/semantic/';
export const SEMANTIC_CACHE = 'semantic-assets-v1';
export const SEMANTIC_SIZE_MB = 165;

function remoteModels(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.search || url.hash || url.username || url.password)
      return null;
    return url.href.endsWith('/') ? url.href : `${url.href}/`;
  } catch {
    return null;
  }
}

/** No desktop os modelos não vão no instalador: vêm deste endereço (VITE_OMNORY_MODELS_URL). */
export const REMOTE_MODELS = remoteModels(import.meta.env['VITE_OMNORY_MODELS_URL']);

export const modelsBase = (base: string): string =>
  base === SEMANTIC_BASE && REMOTE_MODELS ? REMOTE_MODELS : `${base}models/`;

export interface SemanticDoc {
  id: string;
  text: string;
  print: string;
}

export type SemanticRequest =
  | { type: 'init'; base: string }
  | { type: 'upsert'; docs: SemanticDoc[] }
  | { type: 'remove'; ids: string[] }
  | { type: 'clear' }
  | { type: 'query'; id: number; text: string; limit: number; exclude: string[] }
  | { type: 'restore'; entries: { id: string; vector: Float32Array; print: string }[] }
  | { type: 'snapshot'; id: number };

export type SemanticResponse =
  | { type: 'progress'; loaded: number; total: number }
  | { type: 'ready' }
  | { type: 'failed'; reason: string }
  | { type: 'indexed'; indexed: number; pending: number }
  | { type: 'result'; id: number; hits: SemanticHit[] }
  | {
      type: 'snapshot';
      id: number;
      entries: { id: string; vector: Float32Array; print: string }[];
    };
