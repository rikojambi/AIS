import type { FastifyReply, FastifyRequest } from 'fastify';
import { forbidden, unauthorized } from '../errors.js';
import { loadIdentity } from '../services/identity.js';
import { ctxOf } from '../types.js';

export async function requireAuth(request: FastifyRequest, _reply: FastifyReply): Promise<void> {
  if (!request.ctx) throw unauthorized();
  const identity = await loadIdentity(request.ctx.userId);
  if (!identity || !identity.isActive) throw unauthorized('Akun tidak aktif atau telah dihapus.');

  request.ctx = {
    ...request.ctx,
    schoolId: identity.schoolId,
    username: identity.username,
    fullName: identity.fullName,
    roles: identity.roles,
    permissions: identity.permissions,
    isSuperAdmin: identity.isSuperAdmin,
  };
}

export function requirePermission(...codes: string[]) {
  return async (request: FastifyRequest, _reply: FastifyReply): Promise<void> => {
    const ctx = ctxOf(request);
    if (ctx.isSuperAdmin) return;
    if (!codes.every((code) => ctx.permissions.includes(code))) throw forbidden();
  };
}

export function requireRole(...roleNames: string[]) {
  return async (request: FastifyRequest, _reply: FastifyReply): Promise<void> => {
    const ctx = ctxOf(request);
    if (ctx.isSuperAdmin) return;
    if (!roleNames.some((role) => ctx.roles.includes(role))) throw forbidden();
  };
}
