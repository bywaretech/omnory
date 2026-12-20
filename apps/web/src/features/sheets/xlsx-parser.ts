import { strFromU8, unzipSync } from 'fflate';
import {
  childElements,
  extractRels,
  findDescendants,
  firstChild,
  parseXml,
  textOf,
} from '../docx/docx-parser';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MAX_ENTRY_BYTES = 64 * 1024 * 1024;
const MAX_TOTAL_BYTES = 160 * 1024 * 1024;
const MAX_SHEET_ROWS = 5000;
const MAX_SHEET_COLS = 200;

export interface ParsedSheet {
  name: string;
  rows: string[][];
  totalRows: number;
  truncated: boolean;
}

export function isXlsxFile(mime: string, name: string): boolean {
  return mime === XLSX_MIME || name.toLowerCase().endsWith('.xlsx');
}

export function columnIndex(ref: string): number {
  let col = 0;
  for (const ch of ref.toUpperCase()) {
    const code = ch.charCodeAt(0);
    if (code < 65 || code > 90) break;
    col = col * 26 + (code - 64);
  }
  return col - 1;
}

function formatNumber(raw: string): string {
  const n = Number(raw);
  if (!Number.isFinite(n)) return raw;
  if (Number.isInteger(n)) return String(n);
  return String(Number(n.toPrecision(12)));
}

export function parseXlsxBytes(bytes: Uint8Array): ParsedSheet[] {
  let total = 0;
  const archive = unzipSync(bytes, {
    filter: (file) => {
      if (
        !/^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(
          file.name,
        )
      )
        return false;
      if (file.originalSize > MAX_ENTRY_BYTES) throw new Error('xlsx.entryTooLarge');
      total += file.originalSize;
      if (total > MAX_TOTAL_BYTES) throw new Error('xlsx.tooLarge');
      return true;
    },
  });
  const workbook = archive['xl/workbook.xml'];
  if (!workbook) throw new Error('xlsx.invalid');
  const rels = extractRels(
    archive['xl/_rels/workbook.xml.rels'] ? strFromU8(archive['xl/_rels/workbook.xml.rels']) : null,
  );
  const shared: string[] = [];
  const sharedEntry = archive['xl/sharedStrings.xml'];
  if (sharedEntry) {
    for (const si of findDescendants(parseXml(strFromU8(sharedEntry)), 'si')) {
      const runs = findDescendants(si, 't');
      shared.push(runs.map(textOf).join(''));
    }
  }

  const sheets: ParsedSheet[] = [];
  for (const sheet of findDescendants(parseXml(strFromU8(workbook)), 'sheet')) {
    const relId = sheet.attrs['id'];
    const target = relId ? rels.get(relId)?.target : undefined;
    if (!target) continue;
    const path = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
    const entry = archive[path];
    if (!entry) continue;
    sheets.push(
      parseSheet(sheet.attrs['name'] ?? `Sheet ${sheets.length + 1}`, strFromU8(entry), shared),
    );
  }
  return sheets;
}

function parseSheet(name: string, xml: string, shared: readonly string[]): ParsedSheet {
  const tree = parseXml(xml);
  const data = findDescendants(tree, 'sheetData')[0];
  const rows: string[][] = [];
  let totalRows = 0;
  let width = 0;
  for (const row of data ? childElements(data, 'row') : []) {
    totalRows++;
    if (rows.length >= MAX_SHEET_ROWS) continue;
    const index = Number(row.attrs['r'] ?? rows.length + 1) - 1;
    if (!Number.isInteger(index) || index < 0 || index > 1_048_575) continue;
    while (rows.length < index && rows.length < MAX_SHEET_ROWS) rows.push([]);
    if (rows.length >= MAX_SHEET_ROWS) continue;
    const cells: string[] = [];
    let cursor = 0;
    for (const cell of childElements(row, 'c')) {
      const ref = cell.attrs['r'];
      const col = ref ? columnIndex(ref) : cursor;
      cursor = col + 1;
      if (col < 0 || col >= MAX_SHEET_COLS) continue;
      const type = cell.attrs['t'];
      const v = firstChild(cell, 'v');
      let value = v ? textOf(v) : '';
      if (type === 's') value = shared[Number(value)] ?? '';
      else if (type === 'inlineStr') value = findDescendants(cell, 't').map(textOf).join('');
      else if (type === 'b') value = value === '1' ? 'TRUE' : 'FALSE';
      else if (type !== 'str' && type !== 'e' && value) value = formatNumber(value);
      while (cells.length < col) cells.push('');
      cells[col] = value;
    }
    width = Math.max(width, cells.length);
    rows.push(cells);
  }
  while (rows.length > 0 && rows[rows.length - 1]!.every((c) => c === '')) rows.pop();
  const normalized = rows.map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ''));
  return { name, rows: normalized, totalRows, truncated: totalRows > MAX_SHEET_ROWS };
}
