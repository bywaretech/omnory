import { describe, expect, it } from 'vitest';
import { embedFor } from './embeds';

describe('embeds', () => {
  it('builds privacy-friendly embed urls', () => {
    expect(embedFor('https://vimeo.com/76979871')?.src).toBe(
      'https://player.vimeo.com/video/76979871?dnt=1',
    );
    expect(embedFor('https://www.loom.com/share/0123456789abcdef0123456789abcdef')?.src).toBe(
      'https://www.loom.com/embed/0123456789abcdef0123456789abcdef',
    );
    expect(embedFor('https://www.figma.com/design/AbCdEfGhIjKl/Thing?node-id=1')?.src).toBe(
      'https://embed.figma.com/design/AbCdEfGhIjKl?embed-host=omnory',
    );
    expect(embedFor('https://codepen.io/someone/pen/abcdEF')?.src).toBe(
      'https://codepen.io/someone/embed/abcdEF?default-tab=result',
    );
  });

  it('rejects unsafe or unknown urls', () => {
    expect(embedFor('http://vimeo.com/76979871')).toBeNull();
    expect(embedFor('https://user:pw@vimeo.com/76979871')).toBeNull();
    expect(embedFor('https://evil.com/vimeo.com/76979871')).toBeNull();
    expect(embedFor('https://codepen.io/../pen/x')).toBeNull();
    expect(embedFor('javascript:alert(1)')).toBeNull();
  });
});
