import { describe, expect, it } from 'vitest';
import { isLikelyTextBytes, isTextLikeFile, languageForFilename } from './text-files';

describe('universal text and config file detection', () => {
  it('recognizes YAML, JSON, TOML, ENV, code, SQL, shell, logs and markdown', () => {
    for (const [name, expected] of [
      ['docker-compose.yml', 'yaml'],
      ['workflow.yaml', 'yaml'],
      ['package.json', 'json'],
      ['config.toml', 'plaintext'],
      ['.env.local', 'shell'],
      ['Dockerfile', 'shell'],
      ['schema.sql', 'sql'],
      ['index.tsx', 'tsx'],
      ['app.py', 'python'],
      ['README.md', 'markdown'],
      ['server.log', 'plaintext'],
      ['pom.xml', 'xml'],
    ] as const) {
      expect(isTextLikeFile(name, '')).toBe(true);
      expect(languageForFilename(name, '')).toBe(expected);
    }
    expect(isTextLikeFile('original.bin', 'application/octet-stream')).toBe(false);
    expect(isTextLikeFile('photo.png', 'image/png')).toBe(false);
    expect(isTextLikeFile('doc.pdf', 'application/pdf')).toBe(false);
  });

  it('rejects binary buffers with NUL bytes', () => {
    expect(isLikelyTextBytes(new TextEncoder().encode('version: "3.9"\nservices:\n  web:\n'))).toBe(
      true,
    );
    expect(isLikelyTextBytes(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01]))).toBe(false);
  });
});
