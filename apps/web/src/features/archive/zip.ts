import { unzipSync } from 'fflate';

export interface ZipEntry {
  name: string;
  size: number;
  compressed: number;
}

export const MAX_EXTRACT_ENTRY = 64 * 1024 * 1024;
const MAX_EXTRACT_TOTAL = 256 * 1024 * 1024;
const MAX_LIST = 5000;

const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
  txt: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
  json: 'application/json',
  html: 'text/html',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  mp4: 'video/mp4',
  webm: 'video/webm',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  zip: 'application/zip',
};

export function isZipFile(mime: string, name: string): boolean {
  const lower = name.toLowerCase();
  return (
    mime === 'application/zip' || mime === 'application/x-zip-compressed' || lower.endsWith('.zip')
  );
}

export function isSafeEntryName(name: string): boolean {
  if (!name || name.length > 512 || name.endsWith('/')) return false;
  if (name.startsWith('/') || name.includes('\\') || /^[a-zA-Z]:/.test(name)) return false;
  const parts = name.split('/');
  if (parts.some((p) => p === '..' || p === '.' || p === '')) return false;
  if (parts[0] === '__MACOSX' || parts.at(-1) === '.DS_Store') return false;
  for (let i = 0; i < name.length; i++) if (name.charCodeAt(i) < 0x20) return false;
  return true;
}

function mimeForName(name: string): string {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  return MIME[ext] ?? 'application/octet-stream';
}

export function listZip(bytes: Uint8Array): { entries: ZipEntry[]; unsafe: number } {
  const entries: ZipEntry[] = [];
  let unsafe = 0;
  unzipSync(bytes, {
    filter: (file) => {
      if (file.name.endsWith('/')) return false;
      if (!isSafeEntryName(file.name)) {
        unsafe++;
        return false;
      }
      if (entries.length < MAX_LIST)
        entries.push({ name: file.name, size: file.originalSize, compressed: file.size });
      return false;
    },
  });
  return { entries, unsafe };
}

export function extractZip(bytes: Uint8Array, names: ReadonlySet<string>): File[] {
  let total = 0;
  const out = unzipSync(bytes, {
    filter: (file) => {
      if (!names.has(file.name) || !isSafeEntryName(file.name)) return false;
      if (file.originalSize > MAX_EXTRACT_ENTRY) return false;
      total += file.originalSize;
      if (total > MAX_EXTRACT_TOTAL) throw new Error('zip.tooLarge');
      return true;
    },
  });
  return Object.entries(out).map(([name, data]) => {
    const base = name.split('/').pop() ?? name;
    const copy = new Uint8Array(data.byteLength);
    copy.set(data);
    return new File([copy.buffer], base, { type: mimeForName(base) });
  });
}
