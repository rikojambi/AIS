import { forbidden } from '../errors.js';
import type { AuthContext } from '../types.js';

/**
 * Menentukan school_id yang sah untuk operasi.
 * Super admin boleh memilih sekolah lewat query/body; pengguna lain terikat
 * pada sekolah yang berasal dari token (bukan dari input klien).
 */
export function resolveSchoolId(ctx: AuthContext, requested?: string | null): string {
  if (ctx.isSuperAdmin) {
    if (requested) return requested;
    if (ctx.schoolId) return ctx.schoolId;
    throw forbidden('Pilih sekolah terlebih dahulu untuk operasi ini.');
  }
  if (!ctx.schoolId) {
    throw forbidden('Akun tidak memiliki sekolah aktif.');
  }
  if (requested && requested !== ctx.schoolId) {
    throw forbidden('Anda tidak dapat mengakses data sekolah lain.');
  }
  return ctx.schoolId;
}

export function optionalSchoolId(ctx: AuthContext, requested?: string | null): string | null {
  if (ctx.isSuperAdmin) return requested ?? ctx.schoolId ?? null;
  return ctx.schoolId ?? null;
}
