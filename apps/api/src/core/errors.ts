export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly detail: Record<string, unknown> | undefined;

  constructor(status: number, code: string, detail?: Record<string, unknown>) {
    super(code);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

export const badRequest = (code: string, detail?: Record<string, unknown>) =>
  new AppError(400, code, detail);
export const unauthorized = () => new AppError(401, 'unauthorized');
export const forbidden = (code: string) => new AppError(403, code);
export const notFound = (code = 'not_found') => new AppError(404, code);
export const conflict = (code: string) => new AppError(409, code);
export const paymentRequired = (code: string, detail?: Record<string, unknown>) =>
  new AppError(402, code, detail);
export const tooLarge = (code: string, detail?: Record<string, unknown>) =>
  new AppError(413, code, detail);
export const unavailable = (code: string) => new AppError(503, code);
export const badGateway = (code: string) => new AppError(502, code);
