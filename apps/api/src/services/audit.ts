import { auditLogs } from '@ais/schema';
import type { FastifyRequest } from 'fastify';
import { db } from '../db/client.js';
import type { AuthContext } from '../types.js';

interface AuditInput {
  ctx?: AuthContext;
  request?: FastifyRequest;
  actorId?: string | null;
  actorUsername?: string;
  schoolId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  action: string;
  entity: string;
  entityId?: string;
  before?: unknown;
  after?: unknown;
}

function jsonSafe(value: unknown): unknown {
  if (value === undefined) return null;
  try {
    return JSON.parse(JSON.stringify(value)) as unknown;
  } catch {
    return String(value);
  }
}

export async function audit(input: AuditInput): Promise<void> {
  const ip = input.ip ?? input.request?.ip;
  const userAgent = input.userAgent ?? input.request?.headers['user-agent'];
  await db.insert(auditLogs).values({
    schoolId: input.schoolId ?? input.ctx?.schoolId ?? null,
    actorId: input.actorId ?? input.ctx?.userId ?? null,
    actorUsername: input.actorUsername ?? input.ctx?.username ?? null,
    action: input.action,
    entity: input.entity,
    entityId: input.entityId ?? null,
    before: jsonSafe(input.before) as never,
    after: jsonSafe(input.after) as never,
    ip: ip ?? null,
    userAgent: typeof userAgent === 'string' ? userAgent.slice(0, 500) : null,
  });
}
