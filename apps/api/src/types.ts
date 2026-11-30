import type { FastifyRequest } from 'fastify';

export interface AuthContext {
  userId: string;
  username: string;
  fullName: string;
  schoolId: string | null;
  roles: string[];
  permissions: string[];
  isSuperAdmin: boolean;
  sessionId: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    ctx?: AuthContext;
  }
}

export function ctxOf(request: FastifyRequest): AuthContext {
  if (!request.ctx) {
    throw new Error('Auth context belum tersedia.');
  }
  return request.ctx;
}
