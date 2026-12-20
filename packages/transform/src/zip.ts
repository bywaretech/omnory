import { referenceWarnings } from './reference-warnings';
import { sha256Hex } from '@omnory/crypto';
import { contentTitle } from '@omnory/domain';
import { strToU8, zipSync, type Zippable } from 'fflate';
import { stringifyDelimited } from './csv';
import type { ExportContext, ExportResult } from './export-types';
import { contentToMarkdown } from './markdown';
import { sanitizeFileName, uniqueName } from './names';
import { checkAborted } from './order';

const CODE_EXTENSIONS: Record<string, string> = {
  javascript: 'js',
  typescript: 'ts',
  jsx: 'jsx',
  tsx: 'tsx',
  python: 'py',
  rust: 'rs',
  go: 'go',
  java: 'java',
  cpp: 'cpp',
  c: 'c',
  css: 'css',
  html: 'html',
  json: 'json',
  xml: 'xml',
  yaml: 'yaml',
  markdown: 'md',
  sql: 'sql',
  php: 'php',
  shell: 'sh',
  plaintext: 'txt',
};

export function codeExtension(language: string): string {
  return CODE_EXTENSIONS[language] ?? 'txt';
}

export async function exportZip(context: ExportContext): Promise<ExportResult> {
  const files: Zippable = {};
  const used = new Set<string>();
  const manifest: { id: string; kind: string; path: string; sha256: string; size: number }[] = [];
  const add = async (id: string, kind: string, name: string, data: Uint8Array) => {
    const path = uniqueName(name, used);
    files[path] = [data, { level: kind === 'image' || kind === 'file' ? 0 : 6 }];
    manifest.push({ id, kind, path, sha256: await sha256Hex(data), size: data.length });
  };
  for (const [i, item] of context.items.entries()) {
    checkAborted(context.signal);
    const { content, id } = item.block;
    const prefix = String(i + 1).padStart(2, '0');
    const title = sanitizeFileName(contentTitle(content).slice(0, 60), content.kind);
    if (content.kind === 'image' || content.kind === 'file') {
      if (item.asset)
        await add(
          id,
          content.kind,
          `${prefix} ${sanitizeFileName(content.name, 'arquivo')}`,
          await item.asset.load(),
        );
    } else if (content.kind === 'code') {
      const name = content.filename
        ? sanitizeFileName(content.filename)
        : `${title}.${codeExtension(content.language)}`;
      await add(id, content.kind, `${prefix} ${name}`, strToU8(content.source));
    } else if (content.kind === 'table') {
      await add(
        id,
        content.kind,
        `${prefix} ${title}.csv`,
        strToU8(stringifyDelimited(content.rows, ',')),
      );
    } else if (content.kind !== 'ink') {
      await add(
        id,
        content.kind,
        `${prefix} ${title}.md`,
        strToU8(`${contentToMarkdown(content)}\n`),
      );
    }
    context.onProgress?.((i + 1) / context.items.length);
  }
  files['manifest.json'] = strToU8(
    JSON.stringify(
      { format: 'omnory.export', version: 1, createdAt: new Date().toISOString(), files: manifest },
      null,
      2,
    ),
  );
  return {
    data: zipSync(files),
    mime: 'application/zip',
    extension: 'zip',
    warnings: referenceWarnings(context),
  };
}
