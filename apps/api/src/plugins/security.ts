import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance } from 'fastify';
import { env } from '../config.js';

export async function registerSecurity(app: FastifyInstance): Promise<void> {
  await app.register(cookie, { secret: env.jwtSecret });
  await app.register(helmet, {
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: false,
  });
  await app.register(cors, {
    origin: [env.webOrigin],
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
  });
  await app.register(rateLimit, {
    max: 300,
    timeWindow: '15 minutes',
    allowList: (req) => req.url === '/api/health',
  });
}
