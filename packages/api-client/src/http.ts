import { ApiError } from './errors';

export type Fetcher = typeof fetch;

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  token?: string | null;
  json?: unknown;
  body?: BodyInit;
  headers?: Record<string, string>;
  timeoutMs?: number;
}

export const defaultFetcher: Fetcher = (...args) => globalThis.fetch(...args);

export function joinUrl(base: string, path: string): string {
  return `${base.replace(/\/$/, '')}${path}`;
}

export async function request(
  fetcher: Fetcher,
  url: string,
  options: RequestOptions = {},
): Promise<Response> {
  const headers: Record<string, string> = { ...options.headers };
  if (options.token) headers['authorization'] = `Bearer ${options.token}`;
  if (options.json !== undefined) headers['content-type'] = 'application/json';
  let response: Response;
  try {
    response = await fetcher(url, {
      method: options.method ?? 'GET',
      headers,
      body: options.json !== undefined ? JSON.stringify(options.json) : options.body,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      signal: AbortSignal.timeout(options.timeoutMs ?? 20_000),
    });
  } catch {
    throw new ApiError(0, 'network_error');
  }
  if (response.ok) return response;
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  const { error, ...detail } = body;
  const fallback = response.status >= 500 ? 'server_unavailable' : 'http_error';
  throw new ApiError(response.status, typeof error === 'string' ? error : fallback, detail);
}

export async function requestJson<T>(
  fetcher: Fetcher,
  url: string,
  options: RequestOptions = {},
): Promise<T> {
  const response = await request(fetcher, url, options);
  return (response.status === 204 ? undefined : await response.json()) as T;
}
