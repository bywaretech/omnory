export type EmbedProvider = 'vimeo' | 'loom' | 'figma' | 'codepen';

export interface Embed {
  provider: EmbedProvider;
  src: string;
  host: string;
  ratio: number;
}

export const EMBED_ORIGINS = [
  'https://player.vimeo.com',
  'https://www.loom.com',
  'https://embed.figma.com',
  'https://codepen.io',
] as const;

const FIGMA_KINDS = new Set(['file', 'design', 'proto', 'board', 'slides']);

export function embedFor(raw: string): Embed | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split('/').filter(Boolean);

  if (host === 'vimeo.com' || host === 'www.vimeo.com') {
    const id = parts.find((p) => /^\d{5,12}$/.test(p));
    const hash = parts.find((p, i) => i > 0 && /^[0-9a-f]{6,20}$/.test(p) && parts[i - 1] === id);
    if (!id) return null;
    const query = new URLSearchParams({ dnt: '1' });
    if (hash) query.set('h', hash);
    return {
      provider: 'vimeo',
      src: `https://player.vimeo.com/video/${id}?${query}`,
      host: 'vimeo.com',
      ratio: 9 / 16,
    };
  }
  if (host === 'loom.com' || host === 'www.loom.com') {
    const id = parts[0] === 'share' || parts[0] === 'embed' ? parts[1] : undefined;
    if (!id || !/^[0-9a-f]{20,40}$/.test(id)) return null;
    return {
      provider: 'loom',
      src: `https://www.loom.com/embed/${id}`,
      host: 'loom.com',
      ratio: 9 / 16,
    };
  }
  if (host === 'figma.com' || host === 'www.figma.com') {
    if (!FIGMA_KINDS.has(parts[0] ?? '') || !/^[a-zA-Z0-9]{10,40}$/.test(parts[1] ?? ''))
      return null;
    return {
      provider: 'figma',
      src: `https://embed.figma.com/${parts[0] === 'proto' ? 'proto' : 'design'}/${parts[1]}?embed-host=omnory`,
      host: 'figma.com',
      ratio: 10 / 16,
    };
  }
  if (host === 'codepen.io') {
    const [user, kind, id] = parts;
    if (!user || !/^[A-Za-z0-9_-]{1,40}$/.test(user) || !id || !/^[A-Za-z0-9]{4,12}$/.test(id))
      return null;
    if (kind !== 'pen' && kind !== 'embed') return null;
    return {
      provider: 'codepen',
      src: `https://codepen.io/${user}/embed/${id}?default-tab=result`,
      host: 'codepen.io',
      ratio: 10 / 16,
    };
  }
  return null;
}
