import { randomUUID } from 'node:crypto';
import jwt, { type JwtPayload } from 'jsonwebtoken';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { env } from '../config.js';
import { unauthorized } from '../errors.js';
import type { AuthContext } from '../types.js';

export const ACCESS_COOKIE = 'ais_access';
export const REFRESH_COOKIE = 'ais_refresh';
export const CSRF_COOKIE = 'ais_csrf';
export const CSRF_HEADER = 'x-csrf-token';

const CSRF_SKIP = new Set(['/api/auth/login', '/api/auth/refresh', '/api/health']);

export interface AccessPayload extends JwtPayload {
  sub: string;
  username: string;
  fullName: string;
  schoolId: string | null;
  roles: string[];
  permissions: string[];
  sid: string;
}

export function signAccessToken(payload: Omit<AccessPayload, keyof JwtPayload>): string {
  return jwt.sign(payload, env.jwtSecret, { expiresIn: '15m' });
}

export function verifyAccessToken(token: string): AccessPayload | null {
  try {
    return jwt.verify(token, env.jwtSecret) as AccessPayload;
  } catch {
    return null;
  }
}

export function issueCsrfToken(): string {
  return randomUUID().replaceAll('-', '');
}

export function setAuthCookies(
  reply: FastifyReply,
  options: { accessToken: string; refreshToken: string; csrfToken: string },
): void {
  const secure = env.mode === 'online' && env.isProduction;
  reply.setCookie(ACCESS_COOKIE, options.accessToken, {
    httpOnly: true,
    sameSite: 'strict',
    secure,
    path: '/',
    maxAge: 15 * 60,
  });
  reply.setCookie(REFRESH_COOKIE, options.refreshToken, {
    httpOnly: true,
    sameSite: 'strict',
    secure,
    path: '/api/auth/refresh',
    maxAge: 30 * 24 * 60 * 60,
  });
  reply.setCookie(CSRF_COOKIE, options.csrfToken, {
    httpOnly: false,
    sameSite: 'strict',
    secure,
    path: '/',
    maxAge: 30 * 24 * 60 * 60,
  });
}

export async function authPlugin(app: FastifyInstance): Promise<void> {
  app.addHook('onRequest', async (request: FastifyRequest) => {
    const token = request.cookies[ACCESS_COOKIE];
    if (token) {
      const payload = verifyAccessToken(token);
      if (payload) {
        const ctx: AuthContext = {
          userId: payload.sub,
          username: payload.username,
          fullName: payload.fullName,
          schoolId: payload.schoolId,
          roles: payload.roles,
          permissions: payload.permissions,
          isSuperAdmin: payload.roles.includes('super_admin'),
          sessionId: payload.sid,
        };
        request.ctx = ctx;
      }
    }

    const isMutation = !['GET', 'HEAD', 'OPTIONS'].includes(request.method);
    if (isMutation && !CSRF_SKIP.has(request.url.split('?')[0]!)) {
      const cookieToken = request.cookies[CSRF_COOKIE];
      const headerToken = request.headers[CSRF_HEADER];
      if (!cookieToken || !headerToken || cookieToken !== headerToken) {
        throw unauthorized('Token CSRF tidak valid atau hilang.');
      }
    }
  });
}
