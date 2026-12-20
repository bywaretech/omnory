import { describe, expect, it } from 'vitest';
import { contentSchema } from './schemas';
import { extractYoutubeUrl, youtubeEmbedUrl, youtubeVideo } from './youtube';

describe('YouTube URL boundary', () => {
  it('recognizes supported URL forms and timestamps without forwarding arbitrary parameters', () => {
    for (const url of [
      'https://www.youtube.com/watch?v=M7lc1UVf-VE&t=1m32s',
      'https://www.youtube.com/watch/?v=M7lc1UVf-VE&t=92',
      'https://youtu.be/M7lc1UVf-VE?t=92',
      'https://www.youtu.be/M7lc1UVf-VE?t=92',
      'https://m.youtube.com/shorts/M7lc1UVf-VE?start=92',
      'https://www.youtube.com/live/M7lc1UVf-VE?t=92',
    ]) {
      expect(youtubeVideo(url)).toEqual({ id: 'M7lc1UVf-VE', start: 92 });
    }
    expect(extractYoutubeUrl('Veja isso: https://youtu.be/M7lc1UVf-VE?t=92.')).toBe(
      'https://youtu.be/M7lc1UVf-VE?t=92',
    );
    expect(
      extractYoutubeUrl('Falso https://youtube.com.evil.example/watch?v=M7lc1UVf-VE'),
    ).toBeNull();
    const video = youtubeVideo(
      'https://youtube.com/watch?v=M7lc1UVf-VE&autoplay=1&origin=https://evil.example',
    )!;
    const embed = new URL(youtubeEmbedUrl(video, 'https://omnory.example'));
    expect(embed.origin).toBe('https://www.youtube-nocookie.com');
    expect(embed.searchParams.get('autoplay')).toBe('0');
    expect(embed.searchParams.get('origin')).toBe('https://omnory.example');
  });
  it('rejects spoofed hosts, credentials, scripts, playlists and invalid IDs', () => {
    for (const raw of [
      'https://youtube.com.evil.example/watch?v=M7lc1UVf-VE',
      'https://youtube.com@evil.example/watch?v=M7lc1UVf-VE',
      'https://user@youtube.com/watch?v=M7lc1UVf-VE',
      'https://youtube.com:8443/watch?v=M7lc1UVf-VE',
      'javascript:alert(1)',
      'https://youtube.com/playlist?list=abc',
      'https://youtu.be/../../bad',
      'https://youtube.com/watch?v=bad',
      'https://evil.example/embed/M7lc1UVf-VE',
    ])
      expect(youtubeVideo(raw)).toBeNull();
  });
  it('keeps older links compatible and persists the explicit link-only preference', () => {
    const content = { kind: 'link', url: 'https://youtu.be/M7lc1UVf-VE', title: '', note: '' };
    expect(contentSchema.parse(content)).toEqual(content);
    expect(contentSchema.parse({ ...content, presentation: 'link' })).toMatchObject({
      presentation: 'link',
    });
    expect(contentSchema.safeParse({ ...content, presentation: 'javascript' }).success).toBe(false);
  });
});
