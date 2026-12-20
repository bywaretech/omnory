export type DomainErrorCode =
  | 'storage.unavailable'
  | 'storage.quota'
  | 'storage.futureVersion'
  | 'storage.corrupted'
  | 'vault.locked'
  | 'vault.wrongPassword'
  | 'backup.invalid'
  | 'backup.checksum'
  | 'backup.futureVersion'
  | 'backup.passwordRequired'
  | 'file.tooLarge'
  | 'file.unsupported'
  | 'export.cancelled'
  | 'transform.invalidInput';

export class DomainError extends Error {
  readonly code: DomainErrorCode;
  readonly details: Record<string, string | number> | undefined;

  constructor(
    code: DomainErrorCode,
    details?: Record<string, string | number>,
    options?: ErrorOptions,
  ) {
    super(code, options);
    this.name = 'DomainError';
    this.code = code;
    this.details = details;
  }
}

export function isDomainError(error: unknown, code?: DomainErrorCode): error is DomainError {
  return error instanceof DomainError && (code === undefined || error.code === code);
}
