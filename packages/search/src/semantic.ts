import type { SearchDocument } from './search-index';

export const SEMANTIC_TEXT_LIMIT = 2000;
export const SEMANTIC_MIN_SCORE = 0.38;

export interface SemanticHit {
  id: string;
  score: number;
}

export function semanticText(doc: SearchDocument): string {
  if (doc.deleted) return '';
  const clean = (value: string) => value.replace(/\s+/g, ' ').trim();
  const body = clean(doc.body),
    title = clean(doc.title);
  const parts = [body.startsWith(title) ? '' : title, body, clean(doc.ocr), clean(doc.name)];
  const text = [...new Set(parts.filter(Boolean))].join(' ');
  return text.length < 3 ? '' : text.slice(0, SEMANTIC_TEXT_LIMIT);
}

export function fingerprint(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${text.length.toString(36)}.${(hash >>> 0).toString(36)}`;
}

export function normalizeVector(vector: Float32Array): Float32Array {
  let norm = 0;
  for (const v of vector) norm += v * v;
  norm = Math.sqrt(norm);
  if (!Number.isFinite(norm) || norm === 0) return new Float32Array(vector.length);
  return vector.map((v) => v / norm);
}

export class VectorIndex {
  private readonly vectors = new Map<string, { vector: Float32Array; fingerprint: string }>();
  private dimensions = 0;

  get size(): number {
    return this.vectors.size;
  }

  has(id: string, print: string): boolean {
    return this.vectors.get(id)?.fingerprint === print;
  }

  upsert(id: string, vector: Float32Array, print: string): void {
    if (this.dimensions === 0) this.dimensions = vector.length;
    if (vector.length !== this.dimensions) throw new Error('vector dimension mismatch');
    this.vectors.set(id, { vector: normalizeVector(vector), fingerprint: print });
  }

  remove(id: string): void {
    this.vectors.delete(id);
  }

  *entries(): IterableIterator<{ id: string; vector: Float32Array; print: string }> {
    for (const [id, { vector, fingerprint }] of this.vectors)
      yield { id, vector, print: fingerprint };
  }

  clear(): void {
    this.vectors.clear();
    this.dimensions = 0;
  }

  search(
    query: Float32Array,
    limit: number,
    { minScore = SEMANTIC_MIN_SCORE, exclude = new Set<string>() } = {},
  ): SemanticHit[] {
    if (query.length !== this.dimensions || limit <= 0) return [];
    const q = normalizeVector(query);
    const hits: SemanticHit[] = [];
    for (const [id, { vector }] of this.vectors) {
      if (exclude.has(id)) continue;
      let score = 0;
      for (let i = 0; i < q.length; i++) score += q[i]! * vector[i]!;
      if (score >= minScore) hits.push({ id, score });
    }
    return hits.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id)).slice(0, limit);
  }
}

export interface PackedVectors {
  version: 1;
  dims: number;
  ids: string[];
  prints: string[];
  data: string;
}

export function packVectors(
  entries: readonly { id: string; vector: Float32Array; print: string }[],
): PackedVectors | null {
  const dims = entries[0]?.vector.length ?? 0;
  if (dims === 0) return null;
  const usable = entries.filter((e) => e.vector.length === dims);
  const bytes = new Int8Array(usable.length * dims);
  usable.forEach((entry, row) => {
    for (let i = 0; i < dims; i++)
      bytes[row * dims + i] = Math.max(-127, Math.min(127, Math.round(entry.vector[i]! * 127)));
  });
  let binary = '';
  const view = new Uint8Array(bytes.buffer);
  for (let i = 0; i < view.length; i += 0x8000)
    binary += String.fromCharCode(...view.subarray(i, i + 0x8000));
  return {
    version: 1,
    dims,
    ids: usable.map((e) => e.id),
    prints: usable.map((e) => e.print),
    data: btoa(binary),
  };
}

export function unpackVectors(
  packed: PackedVectors,
): { id: string; vector: Float32Array; print: string }[] {
  if (packed.version !== 1 || !Number.isInteger(packed.dims) || packed.dims <= 0) return [];
  if (packed.ids.length !== packed.prints.length) return [];
  const binary = atob(packed.data);
  if (binary.length !== packed.ids.length * packed.dims) return [];
  const bytes = new Int8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = (binary.charCodeAt(i) << 24) >> 24;
  return packed.ids.map((id, row) => {
    const vector = new Float32Array(packed.dims);
    for (let i = 0; i < packed.dims; i++) vector[i] = bytes[row * packed.dims + i]! / 127;
    return { id, vector, print: packed.prints[row]! };
  });
}
