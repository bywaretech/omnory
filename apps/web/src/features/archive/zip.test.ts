import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { extractZip, isSafeEntryName, listZip } from './zip';

describe('zip viewer', () => {
  it('rejects traversal and junk paths', () => {
    expect(isSafeEntryName('docs/a.txt')).toBe(true);
    expect(isSafeEntryName('../etc/passwd')).toBe(false);
    expect(isSafeEntryName('/abs.txt')).toBe(false);
    expect(isSafeEntryName('a\\b.txt')).toBe(false);
    expect(isSafeEntryName('C:/x.txt')).toBe(false);
    expect(isSafeEntryName('__MACOSX/a.txt')).toBe(false);
    expect(isSafeEntryName('dir/')).toBe(false);
  });

  it('lists without extracting and extracts only selected entries', () => {
    const bytes = zipSync({
      'notes/a.md': strToU8('# A'),
      'b.png': new Uint8Array([1, 2, 3]),
      '../evil.txt': strToU8('x'),
    });
    const { entries, unsafe } = listZip(bytes);
    expect(entries.map((e) => e.name).sort()).toEqual(['b.png', 'notes/a.md']);
    expect(unsafe).toBe(1);
    const files = extractZip(bytes, new Set(['notes/a.md', '../evil.txt']));
    expect(files).toHaveLength(1);
    expect(files[0]!.name).toBe('a.md');
    expect(files[0]!.type).toBe('text/markdown');
  });
});
