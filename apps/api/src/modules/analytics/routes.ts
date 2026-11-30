import type { FastifyInstance } from 'fastify';
import { requireAuth, requirePermission } from '../../middleware/rbac.js';
import { audit } from '../../services/audit.js';
import { resolveSchoolId } from '../../services/scope.js';
import { ctxOf } from '../../types.js';
import { validate } from '../../errors.js';
import { analyticsFilterSchema, studentParamSchema } from './schemas.js';
import {
  assertStudentAccessible,
  classAnalytics,
  learningObjectiveAnalytics,
  listOptions,
  overview,
  pretestPosttest,
  recomputeProgress,
  resolveFilters,
  studentAnalytics,
  studentOptions,
} from './service.js';

export async function registerAnalyticsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/analytics/options', { preHandler: [requireAuth, requirePermission('analytics:read')] }, async (request) => {
    const ctx = ctxOf(request);
    const schoolId = resolveSchoolId(ctx, (request.query as { schoolId?: string }).schoolId);
    return listOptions(schoolId);
  });

  app.get('/api/analytics/overview', { preHandler: [requireAuth, requirePermission('analytics:read')] }, async (request) => {
    const filters = await resolveFilters(ctxOf(request), validate(analyticsFilterSchema, request.query ?? {}));
    return overview(filters);
  });

  app.get('/api/analytics/classes', { preHandler: [requireAuth, requirePermission('analytics:read')] }, async (request) => {
    const filters = await resolveFilters(ctxOf(request), validate(analyticsFilterSchema, request.query ?? {}));
    return classAnalytics(filters);
  });

  app.get('/api/analytics/objectives', { preHandler: [requireAuth, requirePermission('analytics:read')] }, async (request) => {
    const filters = await resolveFilters(ctxOf(request), validate(analyticsFilterSchema, request.query ?? {}));
    return learningObjectiveAnalytics(filters);
  });

  app.get('/api/analytics/students', { preHandler: [requireAuth, requirePermission('analytics:read')] }, async (request) => {
    const filters = await resolveFilters(ctxOf(request), validate(analyticsFilterSchema, request.query ?? {}));
    return studentOptions(filters);
  });

  app.get('/api/analytics/students/:studentId', { preHandler: [requireAuth, requirePermission('analytics:read')] }, async (request) => {
    const ctx = ctxOf(request);
    const filters = await resolveFilters(ctx, validate(analyticsFilterSchema, request.query ?? {}));
    const { studentId } = validate(studentParamSchema, request.params);
    await assertStudentAccessible(filters, studentId);
    return studentAnalytics(filters, studentId);
  });

  app.get('/api/analytics/pretest-posttest', { preHandler: [requireAuth, requirePermission('analytics:read')] }, async (request) => {
    const filters = await resolveFilters(ctxOf(request), validate(analyticsFilterSchema, request.query ?? {}));
    return pretestPosttest(filters);
  });

  app.post('/api/analytics/progress/recompute', { preHandler: [requireAuth, requirePermission('analytics:read')] }, async (request) => {
    const ctx = ctxOf(request);
    const filters = await resolveFilters(ctx, validate(analyticsFilterSchema, request.query ?? {}));
    const result = await recomputeProgress(filters);
    await audit({
      ctx,
      request,
      action: 'analytics:progress_recompute',
      entity: 'student_progress',
      entityId: filters.schoolId,
      after: result,
    });
    return result;
  });
}
