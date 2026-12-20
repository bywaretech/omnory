export interface YoutubeVideo {
  id: string;
  start: number;
}
const HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

const SHORT_HOSTS = new Set(['youtu.be', 'www.youtu.be']);

export function youtubeVideo(raw: string): YoutubeVideo | null {
  try {
    const url = new URL(raw.trim());
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port)
      return null;
    let id: string | undefined;
    const parts = url.pathname.split('/').filter(Boolean);
    if (SHORT_HOSTS.has(url.hostname)) id = parts.length === 1 ? parts[0] : undefined;
    else if (HOSTS.has(url.hostname)) {
      if (url.pathname === '/watch' || url.pathname === '/watch/')
        id = url.searchParams.get('v') ?? undefined;
      else if (parts.length === 2 && ['embed', 'shorts', 'live'].includes(parts[0]!)) id = parts[1];
    }
    if (!id || !/^[a-zA-Z0-9_-]{11}$/.test(id)) return null;
    const time = url.searchParams.get('t') ?? url.searchParams.get('start') ?? '';
    const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(time);
    const start = /^\d+$/.test(time)
      ? Number(time)
      : match
        ? Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0)
        : 0;
    return { id, start: Number.isSafeInteger(start) && start <= 604800 ? start : 0 };
  } catch {
    return null;
  }
}

/** Extract the first trusted YouTube URL present in plain text, if any. */
export function extractYoutubeUrl(text: string): string | null {
  const matches = text.match(/https?:\/\/[^\s<>"')\]]+/gi);
  if (!matches) return null;
  for (const raw of matches) {
    const cleaned = raw.replace(/[.,;:!?]+$/, '');
    if (youtubeVideo(cleaned)) return cleaned;
  }
  return null;
}

export function youtubeEmbedUrl(video: YoutubeVideo, origin: string): string {
  const url = new URL(`https://www.youtube-nocookie.com/embed/${video.id}`);
  url.searchParams.set('playsinline', '1');
  url.searchParams.set('autoplay', '0');
  if (video.start) url.searchParams.set('start', String(video.start));
  url.searchParams.set('origin', origin);
  return url.toString();
}
