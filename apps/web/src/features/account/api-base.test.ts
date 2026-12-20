import { describe, expect, it } from 'vitest';
import { parseApiUrl } from './api-base';

describe('API base URL', () => {
  it('accepts https and loopback http only, without credentials or query', () => {
    expect(parseApiUrl('https://omnory.example.com/api/')).toBe('https://omnory.example.com/api');
    expect(parseApiUrl('http://127.0.0.1:8787')).toBe('http://127.0.0.1:8787');
    expect(parseApiUrl('http://omnory.example.com/api')).toBeNull();
    expect(parseApiUrl('https://user:pass@omnory.example.com')).toBeNull();
    expect(parseApiUrl('https://omnory.example.com/api?x=1')).toBeNull();
    expect(parseApiUrl('javascript:alert(1)')).toBeNull();
    expect(parseApiUrl(undefined)).toBeNull();
  });
});
