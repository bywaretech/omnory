import { badRequest } from './errors.ts';

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z0-9-]{2,63}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const HEX64 = /^[0-9a-f]{64}$/;
export const BASE64 = /^[A-Za-z0-9+/=]+$/;

export function requiredString(value: unknown, max: number, field: string): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > max)
    throw badRequest('invalid_field', { field });
  return value;
}

export function optionalString(value: unknown, max: number): string | undefined {
  return typeof value === 'string' ? value.slice(0, max) : undefined;
}

export function uuid(value: unknown, field: string): string {
  const text = requiredString(value, 36, field);
  if (!UUID.test(text)) throw badRequest('invalid_field', { field });
  return text;
}

export function normalizeEmail(value: unknown): string {
  const email = typeof value === 'string' ? value.trim().toLowerCase().normalize('NFC') : '';
  if (email.length > 254 || !EMAIL.test(email)) throw badRequest('invalid_email');
  return email;
}

export function boundedInt(
  value: string | null,
  fallback: number,
  min: number,
  max: number,
): number {
  const parsed = Number(value ?? fallback);
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, Math.floor(parsed))) : fallback;
}
