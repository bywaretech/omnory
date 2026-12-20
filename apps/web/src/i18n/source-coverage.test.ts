import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { expect, it } from 'vitest';

// Product names, syntax, units, keyboard keys and illustrative sample data are language independent.
const invariant = new Set([
  'px ·',
  'https://',
  'PDF ·',
  'PDF',
  'JSON',
  'Writer',
  'YouTube',
  'Esc',
  'Word (.docx) ·',
  'OCR',
  'OCR:',
  'px',
  'index.ts',
  'PDF Studio',
  'Live Object',
  'CSV',
  'Aa',
  'function',
  'criar()',
  '02 &nbsp; return ideia;',
  '#ideia',
  '#campanha',
  '· schema v',
  'omnory-sync:… / omnory-recovery:…',
]);
const attributes = new Set(['title', 'placeholder', 'aria-label', 'label', 'description', 'alt']);
const walk = (directory: string): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(join(directory, entry.name)) : [join(directory, entry.name)],
  );

it('requires translation keys for visible JSX copy and accessible labels', () => {
  const root = dirname(dirname(fileURLToPath(import.meta.url)));
  const missing: string[] = [];
  for (const file of walk(root).filter((path) => path.endsWith('.tsx'))) {
    const source = ts.createSourceFile(
      file,
      readFileSync(file, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
    const check = (node: ts.Node, value: string) => {
      const text = value.trim().replace(/\s+/g, ' ');
      if (/[A-Za-zÀ-ÿ]{2}/.test(text) && !invariant.has(text)) {
        missing.push(
          `${file.slice(root.length + 1)}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}: ${text}`,
        );
      }
    };
    const visit = (node: ts.Node) => {
      if (ts.isJsxText(node)) check(node, node.text);
      if (
        ts.isJsxAttribute(node) &&
        attributes.has(node.name.getText(source)) &&
        node.initializer &&
        ts.isStringLiteral(node.initializer)
      )
        check(node, node.initializer.text);
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  expect(missing).toEqual([]);
});
