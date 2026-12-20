export function leadingZeroBits(bytes: Uint8Array): number {
  let count = 0;
  for (const byte of bytes) {
    if (byte === 0) {
      count += 8;
      continue;
    }
    return count + Math.clz32(byte) - 24;
  }
  return count;
}

export async function solveChallenge(
  token: string,
  bits: number,
  signal?: AbortSignal,
): Promise<string> {
  if (bits <= 0) return '0';
  const encoder = new TextEncoder();
  for (let nonce = 0; nonce < 2 ** 32; nonce++) {
    if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
    const digest = new Uint8Array(
      await crypto.subtle.digest('SHA-256', encoder.encode(`${token}:${nonce}`)),
    );
    if (leadingZeroBits(digest) >= bits) return String(nonce);
  }
  throw new Error('challenge unsolvable');
}
