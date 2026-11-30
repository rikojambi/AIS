import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { and, desc, eq, isNull, or, sql, type SQL } from 'drizzle-orm';
import { auditLogs, backups } from '@ais/schema';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../../db/client.js';
import { notFound } from '../../errors.js';
import { requireAuth, requirePermission } from '../../middleware/rbac.js';
import { resolveSchoolId } from '../../services/scope.js';
import { backupDir, createBackup, restoreBackup } from '../../services/backup.js';
import {
  readSchedule,
  runScheduledBackup,
  stopBackupScheduler,
  updateSchedule,
} from '../../services/backup-scheduler.js';
import { audit } from '../../services/audit.js';
import { ctxOf } from '../../types.js';

const listQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce.number().int().min(1).max(200).default(20),
  schoolId: z.string().uuid().optional(),
  action: z.string().max(120).optional(),
  entity: z.string().max(80).optional(),
});

export async function registerSystemRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('onClose', () => {
    stopBackupScheduler();
  });

  app.get('/api/audit-logs', { preHandler: [requireAuth, requirePermission('audit:read')] }, async (request) => {
    const ctx = ctxOf(request);
    const query = listQuery.parse(request.query);
    const conditions: SQL[] = [];
    if (!ctx.isSuperAdmin || query.schoolId) {
      const scopedId = resolveSchoolId(ctx, query.schoolId);
      conditions.push(
        ctx.isSuperAdmin ? or(eq(auditLogs.schoolId, scopedId), isNull(auditLogs.schoolId))! : eq(auditLogs.schoolId, scopedId),
      );
    }
    if (query.action) conditions.push(sql`${auditLogs.action} ILIKE ${`%${query.action}%`}`);
    if (query.entity) conditions.push(eq(auditLogs.entity, query.entity));
    const where = conditions.length ? and(...conditions) : undefined;
    const rows = await db
      .select()
      .from(auditLogs)
      .where(where)
      .orderBy(desc(auditLogs.createdAt))
      .limit(query.perPage)
      .offset((query.page - 1) * query.perPage);
    const [countRow] = await db.select({ value: sql<number>`count(*)::int` }).from(auditLogs).where(where);
    return {
      items: rows,
      meta: {
        page: query.page,
        perPage: query.perPage,
        total: countRow?.value ?? 0,
        totalPages: Math.max(1, Math.ceil((countRow?.value ?? 0) / query.perPage)),
      },
    };
  });

  app.get('/api/system/backups', { preHandler: [requireAuth, requirePermission('system:backup')] }, async (request) => {
    const query = z.object({ page: z.coerce.number().int().min(1).default(1), perPage: z.coerce.number().int().min(1).max(100).default(20) }).parse(request.query);
    const rows = await db.select().from(backups).orderBy(desc(backups.createdAt)).limit(query.perPage).offset((query.page - 1) * query.perPage);
    return { items: rows };
  });

  app.post('/api/system/backups', { preHandler: [requireAuth, requirePermission('system:backup')] }, async (request) => {
    const ctx = ctxOf(request);
    const body = z.object({ note: z.string().max(500).optional() }).parse(request.body ?? {});
    const record = await createBackup(ctx.userId, body.note);
    await audit({
      ctx,
      request,
      action: 'system.backup',
      entity: 'backup',
      entityId: record.id,
      after: { filename: record.filename },
    });
    return record;
  });

  app.get('/api/system/backups/:id/download', { preHandler: [requireAuth, requirePermission('system:backup')] }, async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const record = await db.query.backups.findFirst({ where: eq(backups.id, id) });
    if (!record) throw notFound('Backup');
    const content = readFileSync(join(backupDir, record.filename));
    reply.header('Content-Disposition', `attachment; filename="${record.filename}"`);
    reply.type('application/json');
    return content;
  });

  app.post('/api/system/backups/:id/restore', { preHandler: [requireAuth, requirePermission('system:restore')] }, async (request) => {
    const ctx = ctxOf(request);
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const result = await restoreBackup(id, ctx.userId);
    return result;
  });

  app.get('/api/system/backup-schedule', { preHandler: [requireAuth, requirePermission('system:backup')] }, async () => {
    return readSchedule();
  });

  const scheduleSchema = z.object({
    enabled: z.boolean(),
    intervalHours: z.number().int().min(1).max(168),
    retentionDays: z.number().int().min(0).max(365),
  });

  app.patch('/api/system/backup-schedule', { preHandler: [requireAuth, requirePermission('system:backup')] }, async (request) => {
    const ctx = ctxOf(request);
    const body = scheduleSchema.parse(request.body ?? {});
    const updated = updateSchedule(body);
    await audit({
      ctx,
      request,
      action: 'system.backup_schedule_update',
      entity: 'backup_schedule',
      after: body,
    });
    return updated;
  });

  app.post('/api/system/backup-schedule/run', { preHandler: [requireAuth, requirePermission('system:backup')] }, async (request) => {
    const ctx = ctxOf(request);
    const record = await runScheduledBackup(ctx.userId);
    return record;
  });

  app.get('/api/system/health', async () => {
    const [row] = await db.select({ value: sql<number>`1` }).from(auditLogs).limit(1);
    return { status: 'ok', database: Boolean(row), time: new Date().toISOString() };
  });
}
