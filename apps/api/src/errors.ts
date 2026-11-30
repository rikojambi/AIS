import type { ZodType } from 'zod';

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const badRequest = (message: string, details?: unknown) =>
  new AppError(400, 'BAD_REQUEST', message, details);
export const unauthorized = (message = 'Autentikasi diperlukan.') =>
  new AppError(401, 'UNAUTHORIZED', message);
export const forbidden = (message = 'Anda tidak memiliki izin untuk tindakan ini.', details?: unknown) =>
  new AppError(403, 'FORBIDDEN', message, details);
export const notFound = (entity = 'Data') => new AppError(404, 'NOT_FOUND', `${entity} tidak ditemukan.`);
export const conflict = (message: string) => new AppError(409, 'CONFLICT', message);

/** Drizzle membunggal error driver pada `cause`; periksa beberapa level. */
export function hasDatabaseCode(error: unknown, code: string): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current; depth++) {
    if (typeof current === 'object' && 'code' in current && current.code === code) return true;
    current = typeof current === 'object' && 'cause' in current ? current.cause : undefined;
  }
  return false;
}

export function validate<T>(schema: ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw badRequest('Validasi input gagal.', result.error.issues.map((i) => ({
      path: i.path.join('.'),
      message: i.message,
    })));
  }
  return result.data;
}
