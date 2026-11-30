import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { env } from '../../config.js';
import { AppError, validate } from '../../errors.js';
import { requireAuth } from '../../middleware/rbac.js';
import {
  ACCESS_COOKIE,
  CSRF_COOKIE,
  REFRESH_COOKIE,
  issueCsrfToken,
  setAuthCookies,
} from '../../plugins/auth.js';
import { audit } from '../../services/audit.js';
import { loadIdentity } from '../../services/identity.js';
import { ctxOf } from '../../types.js';
import { changePassword, login, logout, refreshSession } from './service.js';

const loginSchema = z.object({
  username: z.string().min(3).max(100),
  password: z.string().min(1).max(200),
});

const changePasswordSchema = z.object({
  oldPassword: z.string().min(1),
  newPassword: z.string().min(10).max(200),
});

export const authRoutes: FastifyPluginAsync = async (app) => {
  app.post(
    '/api/auth/login',
    { config: { rateLimit: { max: env.loginRateLimit, timeWindow: '15 minutes' } } },
    async (request, reply) => {
      const body = validate(loginSchema, request.body);
      try {
        const result = await login(body.username, body.password);
        setAuthCookies(reply, result);
        await audit({
          actorId: result.identity.id,
          actorUsername: result.identity.username,
          schoolId: result.identity.schoolId,
          action: 'auth.login',
          entity: 'user',
          entityId: result.identity.id,
          request,
        });
        return {
          user: {
            id: result.identity.id,
            username: result.identity.username,
            fullName: result.identity.fullName,
            email: result.identity.email,
            schoolId: result.identity.schoolId,
            roles: result.identity.roles,
            permissions: result.identity.permissions,
            isSuperAdmin: result.identity.isSuperAdmin,
            mustChangePassword: result.identity.mustChangePassword,
          },
          csrfToken: result.csrfToken,
        };
      } catch (error) {
        await audit({
          actorUsername: body.username,
          action: 'auth.login_failed',
          entity: 'user',
          request,
          after: { reason: error instanceof AppError ? error.message : 'unknown' },
        });
        throw error;
      }
    },
  );

  app.post('/api/auth/refresh', async (request, reply) => {
    const token = request.cookies[REFRESH_COOKIE];
    if (!token) throw new AppError(401, 'UNAUTHORIZED', 'Refresh token tidak ditemukan.');
    const result = await refreshSession(token);
    setAuthCookies(reply, result);
    return { csrfToken: result.csrfToken };
  });

  app.post('/api/auth/logout', async (request, reply) => {
    const ctx = request.ctx;
    const token = request.cookies[REFRESH_COOKIE];
    await logout(token);
    reply.clearCookie(ACCESS_COOKIE, { path: '/' });
    reply.clearCookie(REFRESH_COOKIE, { path: '/api/auth/refresh' });
    reply.clearCookie(CSRF_COOKIE, { path: '/' });
    if (ctx) {
      await audit({
        ctx,
        action: 'auth.logout',
        entity: 'user',
        entityId: ctx.userId,
        request,
      });
    }
    return { success: true };
  });

  app.get('/api/auth/me', { preHandler: requireAuth }, async (request) => {
    const ctx = ctxOf(request);
    const identity = await loadIdentity(ctx.userId);
    return {
      user: identity,
      csrfToken: request.cookies[CSRF_COOKIE] ?? issueCsrfToken(),
    };
  });

  app.post('/api/auth/change-password', { preHandler: requireAuth }, async (request) => {
    const ctx = ctxOf(request);
    const body = validate(changePasswordSchema, request.body);
    await changePassword(ctx.userId, body.oldPassword, body.newPassword);
    await audit({
      ctx,
      action: 'auth.change_password',
      entity: 'user',
      entityId: ctx.userId,
      request,
    });
    return { success: true };
  });
};
