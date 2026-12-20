import type { SemanticHit } from '@omnory/search';

export const VISUAL_TEXT_MODEL = 'sentence-transformers/clip-ViT-B-32-multilingual-v1';
export const VISUAL_IMAGE_MODEL = 'Xenova/clip-vit-base-patch32';
export const VISUAL_TEXT_FILE = 'model_quint8_avx2';
export const VISUAL_SIZE_MB = 230;
export const VISUAL_MIN_SCORE = 0.25;
export const VISUAL_VECTORS_KEY = 'visualVectors.v1';
export const VISUAL_MODEL_ID = `${VISUAL_TEXT_MODEL}+${VISUAL_IMAGE_MODEL}`;

export interface VisualItem {
  id: string;
  print: string;
  bytes: ArrayBuffer;
  mime: string;
}

export interface VectorEntry {
  id: string;
  vector: Float32Array;
  print: string;
}

export type VisualRequest =
  | { type: 'init'; base: string; pace: number }
  | { type: 'index'; item: VisualItem }
  | { type: 'skip' }
  | { type: 'remove'; ids: string[] }
  | { type: 'clear' }
  | { type: 'query'; id: number; text: string; limit: number; exclude: string[] }
  | { type: 'restore'; entries: VectorEntry[] }
  | { type: 'snapshot'; id: number };

export type VisualResponse =
  | { type: 'progress'; loaded: number; total: number }
  | { type: 'ready' }
  | { type: 'next' }
  | { type: 'failed'; reason: string }
  | { type: 'indexed'; indexed: number }
  | { type: 'result'; id: number; hits: SemanticHit[] }
  | { type: 'snapshot'; id: number; entries: VectorEntry[] };
