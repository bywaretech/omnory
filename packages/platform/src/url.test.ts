import { describe, expect, it } from 'vitest';
import { parseSafeUrlForPlatform } from './url';

describe('external URL boundary shared by web and desktop', () => {
  it.each([
    'javascript:alert(1)',
    'data:text/html,hello',
    'file:///etc/passwd',
    'smb://host/share',
    'https://trusted.example@evil.example/',
    'https://user:secret@example.com/',
    'https://exam\nple.com/',
    'https://example.com/\u007f',
    'not a URL',
  ])('rejects %j', (input) => {
    expect(parseSafeUrlForPlatform(input)).toBeNull();
  });

  it.each([
    'https://example.com/a?q=1#section',
    'http://localhost:3000/',
    'mailto:hello@example.com',
  ])('accepts %j', (input) => {
    expect(parseSafeUrlForPlatform(input)).toBe(input);
  });
});
