const ALLOWED = new Set(['http:', 'https:', 'mailto:']);

export function parseSafeUrlForPlatform(input: string): string | null {
  if (
    [...input].some((char) => {
      const code = char.codePointAt(0)!;
      return code < 32 || (code >= 127 && code <= 159);
    })
  )
    return null;
  try {
    const url = new URL(input);
    return ALLOWED.has(url.protocol) && !url.username && !url.password ? url.toString() : null;
  } catch {
    return null;
  }
}
