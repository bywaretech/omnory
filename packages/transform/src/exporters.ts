import { referenceWarnings } from './reference-warnings';
import { orderedTableRows } from '@omnory/domain';
import { richTableWarnings } from './rich-warnings';
import { contentToPlainText, SCHEMA_VERSION } from '@omnory/domain';
import { type Delimiter, stringifyDelimited } from './csv';
import type { ExportContext, ExportResult, ExportWarning } from './export-types';
import { contentToMarkdown } from './markdown';
import { checkAborted } from './order';
import { sanitizeFileName } from './names';

const encoder = new TextEncoder();

export function exportTxt(context: ExportContext): ExportResult {
  const warnings: ExportWarning[] = referenceWarnings(context);
  let skipped = 0;
  const parts: string[] = [];
  for (const item of context.items) {
    checkAborted(context.signal);
    const text = item.selectionText ?? contentToPlainText(item.block.content);
    if (item.block.content.kind === 'ink' || item.block.content.kind === 'image') {
      if (!item.selectionText && !text) skipped++;
    }
    if (text.length > 0) parts.push(text);
  }
  if (skipped > 0) warnings.push({ code: 'nonTextSkipped', count: skipped });
  return {
    data: encoder.encode(parts.join(context.separator)),
    mime: 'text/plain;charset=utf-8',
    extension: 'txt',
    warnings,
  };
}

export function exportMarkdown(
  context: ExportContext,
  assetPaths?: ReadonlyMap<string, string>,
): ExportResult {
  const warnings: ExportWarning[] = [...richTableWarnings(context), ...referenceWarnings(context)];
  let references = 0;
  const parts: string[] = [];
  for (const item of context.items) {
    checkAborted(context.signal);
    if (item.selectionText !== undefined) {
      parts.push(item.selectionText);
      continue;
    }
    const assetPath = item.asset ? assetPaths?.get(item.asset.meta.id) : undefined;
    if (item.asset && !assetPath) references++;
    const md = contentToMarkdown(item.block.content, assetPath);
    if (md.length > 0) parts.push(md);
  }
  if (references > 0) warnings.push({ code: 'attachmentsAsReferences', count: references });
  return {
    data: encoder.encode(`${parts.join('\n\n')}\n`),
    mime: 'text/markdown;charset=utf-8',
    extension: 'md',
    warnings,
  };
}

export function exportJson(context: ExportContext, mode: 'product' | 'payload'): ExportResult {
  const ids = new Set(context.items.map((item) => item.block.id));
  const payload =
    mode === 'product'
      ? {
          format: 'omnory.selection',
          schemaVersion: SCHEMA_VERSION,
          exportedAt: new Date().toISOString(),
          blocks: context.items.map((item) => item.block),
          placements: context.items.map((item) => item.placement).filter(Boolean),
          connectors: context.connectors.filter((c) => ids.has(c.from) && ids.has(c.to)),
        }
      : context.items.map((item) => {
          const content = item.block.content;
          if (content.kind === 'code' && content.language === 'json') {
            try {
              return JSON.parse(content.source) as unknown;
            } catch {
              return content.source;
            }
          }
          if (content.kind === 'table') return orderedTableRows(content).map((r) => r.cells);
          if (content.kind === 'checklist') return content;
          return contentToPlainText(content);
        });
  const value =
    mode === 'payload' && Array.isArray(payload) && payload.length === 1 ? payload[0] : payload;
  return {
    data: encoder.encode(JSON.stringify(value, null, 2)),
    mime: 'application/json',
    extension: 'json',
    warnings: mode === 'payload' ? referenceWarnings(context) : [],
  };
}

export function exportCsv(
  context: ExportContext,
  delimiter: Delimiter,
  guardFormulas: boolean,
): ExportResult {
  const tables = context.items.filter((item) => item.block.content.kind === 'table');
  const warnings: ExportWarning[] = referenceWarnings(context);
  if (tables.length === 0) warnings.push({ code: 'noTables' });
  if (guardFormulas) warnings.push({ code: 'formulaGuard' });
  const chunks = tables.map((item) =>
    item.block.content.kind === 'table'
      ? stringifyDelimited(
          orderedTableRows(item.block.content).map((r) => r.cells),
          delimiter,
          { guardFormulas },
        )
      : '',
  );
  const bom = delimiter === ';' ? '﻿' : '';
  return {
    data: encoder.encode(bom + chunks.join('\r\n\r\n')),
    mime: delimiter === '\t' ? 'text/tab-separated-values;charset=utf-8' : 'text/csv;charset=utf-8',
    extension: delimiter === '\t' ? 'tsv' : 'csv',
    warnings,
  };
}

export function suggestedName(base: string, extension: string): string {
  return `${sanitizeFileName(base || 'omnory')}.${extension}`;
}
