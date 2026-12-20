const SAFE_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

export function parseSafeUrl(input: string): URL | null {
  const trimmed = input.trim();
  if (trimmed.length === 0 || trimmed.length > 8192) return null;
  try {
    const url = new URL(trimmed);
    return SAFE_PROTOCOLS.has(url.protocol) ? url : null;
  } catch {
    return null;
  }
}

export function looksLikeUrl(input: string): boolean {
  const trimmed = input.trim();
  if (/\s/.test(trimmed)) return false;
  return /^(https?:\/\/|mailto:)/i.test(trimmed) && parseSafeUrl(trimmed) !== null;
}

export function normalizeUrlInput(input: string): string | null {
  const trimmed = input.trim();
  if (trimmed.length === 0) return null;
  const direct = parseSafeUrl(trimmed);
  if (direct) return direct.toString();
  if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(trimmed)) {
    return parseSafeUrl(`https://${trimmed}`)?.toString() ?? null;
  }
  return null;
}
