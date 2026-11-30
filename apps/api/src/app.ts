import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import { ZodError } from 'zod';
import { env } from './config.js';
import { AppError } from './errors.js';
import { authPlugin } from './plugins/auth.js';
import { registerSecurity } from './plugins/security.js';
import { authRoutes as registerAuthRoutes } from './modules/auth/routes.js';
import { registerMasterRoutes } from './modules/master/routes.js';
import { peopleRoutes as registerPeopleRoutes } from './modules/master/people.js';
import { registerCurriculumRoutes } from './modules/curriculum/routes.js';
import { registerQuestionRoutes } from './modules/questions/routes.js';
import { registerExamRoutes } from './modules/exams/routes.js';
import { registerDashboardRoutes } from './modules/dashboard/routes.js';
import { registerAnalyticsRoutes } from './modules/analytics/routes.js';
import { registerPsychometricsRoutes } from './modules/psychometrics/routes.js';
import { registerReportRoutes } from './modules/reports/routes.js';
import { registerSystemRoutes } from './modules/system/routes.js';
import './types.js';

const here = dirname(fileURLToPath(import.meta.url));
const webDist = resolve(here, '../../web/dist');

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: env.isTest ? false : { level: env.isProduction ? 'warn' : 'info' },
    trustProxy: true,
  });

  // Error handler harus terpasang sebelum rute didaftarkan agar dipakai semua rute.
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.statusCode).send({
        error: { code: error.code, message: error.message, details: error.details },
      });
    }
    if (error instanceof ZodError) {
      return reply.status(400).send({
        error: { code: 'VALIDATION_ERROR', message: 'Permintaan tidak valid.', details: error.flatten() },
      });
    }
    const err = error as { statusCode?: number; message?: string };
    const statusCode = typeof err.statusCode === 'number' ? err.statusCode : 500;
    if (statusCode >= 400 && statusCode < 500) {
      return reply.status(statusCode).send({
        error: { code: 'REQUEST_ERROR', message: err.message ?? 'Permintaan tidak valid.' },
      });
    }
    request.log.error(error);
    return reply.status(500).send({
      error: { code: 'INTERNAL_ERROR', message: 'Terjadi kesalahan pada server.' },
    });
  });

  await registerSecurity(app);
  await authPlugin(app);

  app.get('/api/health', async () => ({ status: 'ok', service: 'ais-api', time: new Date().toISOString() }));

  await app.register(registerAuthRoutes);
  await app.register(registerMasterRoutes);
  await app.register(registerPeopleRoutes);
  await app.register(registerCurriculumRoutes);
  await app.register(registerQuestionRoutes);
  await app.register(registerExamRoutes);
  await app.register(registerDashboardRoutes);
  await app.register(registerAnalyticsRoutes);
  await app.register(registerPsychometricsRoutes);
  await app.register(registerReportRoutes);
  await app.register(registerSystemRoutes);

  if (existsSync(webDist)) {
    await app.register(fastifyStatic, {
      root: webDist,
      prefix: '/',
      wildcard: false,
      decorateReply: true,
    });
    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith('/api/') || request.url.startsWith('/ws')) {
        return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Endpoint tidak ditemukan.' } });
      }
      const indexPath = resolve(webDist, 'index.html');
      if (existsSync(indexPath)) {
        reply.type('text/html');
        return reply.send(readFileSync(indexPath));
      }
      return reply.status(404).send('AIS web build tidak ditemukan.');
    });
  } else {
    app.setNotFoundHandler((request, reply) => {
      return reply.status(404).send({
        error: { code: 'NOT_FOUND', message: `Endpoint ${request.url} tidak ditemukan.` },
      });
    });
  }

  return app;
}
