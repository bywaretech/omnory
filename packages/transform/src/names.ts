const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;

export function sanitizeFileName(input: string, fallback = 'item'): string {
  const cleaned = input
    .normalize('NFC')
    // eslint-disable-next-line no-control-regex -- control characters are exactly what must be stripped
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, 120)
    .trim();
  if (!cleaned || RESERVED.test(cleaned)) return fallback;
  return cleaned;
}

export function uniqueName(name: string, used: Set<string>): string {
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  let candidate = name;
  let i = 2;
  while (used.has(candidate.toLowerCase())) candidate = `${stem} (${i++})${ext}`;
  used.add(candidate.toLowerCase());
  return candidate;
}

export function isSafeArchivePath(path: string): boolean {
  if (path.length === 0 || path.length > 512) return false;
  if (path.startsWith('/') || path.startsWith('\\') || /^[a-z]:/i.test(path)) return false;
  const hasControl = (segment: string) => [...segment].some((char) => char.charCodeAt(0) < 0x20);
  return path
    .split(/[\\/]/)
    .every((segment) => segment !== '..' && segment !== '' && !hasControl(segment));
}
