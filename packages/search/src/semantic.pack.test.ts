import { describe, expect, it } from 'vitest';
import { packVectors, unpackVectors, VectorIndex } from './semantic';

describe('semantic vector packing', () => {
  it('round-trips quantized vectors with stable ranking', () => {
    const a = new Float32Array([0.6, 0.8, 0]);
    const b = new Float32Array([0, 0.6, 0.8]);
    const packed = packVectors([
      { id: 'a', vector: a, print: 'pa' },
      { id: 'b', vector: b, print: 'pb' },
    ])!;
    expect(packed.dims).toBe(3);
    const restored = unpackVectors(JSON.parse(JSON.stringify(packed)));
    expect(restored.map((r) => r.id)).toEqual(['a', 'b']);
    const index = new VectorIndex();
    for (const r of restored) index.upsert(r.id, r.vector, r.print);
    expect(index.has('a', 'pa')).toBe(true);
    expect(index.search(new Float32Array([0.6, 0.8, 0]), 1)[0]!.id).toBe('a');
  });

  it('rejects corrupt payloads', () => {
    expect(
      unpackVectors({ version: 1, dims: 3, ids: ['x'], prints: ['p'], data: btoa('ab') }),
    ).toEqual([]);
  });
});
