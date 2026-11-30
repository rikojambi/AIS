import type { FastifyInstance } from 'fastify';
import { validate } from '../../errors.js';
import { requireAuth, requirePermission, requireRole } from '../../middleware/rbac.js';
import { audit } from '../../services/audit.js';
import { ctxOf } from '../../types.js';
import {
  analyzeSchema,
  assessmentQuerySchema,
  historyParamSchema,
  remedialQuerySchema,
  rubricCreateSchema,
  rubricListSchema,
  rubricParamSchema,
  rubricUpdateSchema,
} from './schemas.js';
import {
  analyzeAssessment,
  authenticAssessment,
  createRubric,
  deleteRubric,
  hotsAnalysis,
  listAssessments,
  listItemAnalyses,
  listReliability,
  listRubrics,
  remedialRecommendations,
  reliabilityHistory,
  updateRubric,
} from './service.js';

const teacher = [requireAuth, requirePermission('analytics:read'), requireRole('teacher', 'school_admin')];
const rubricEditor = [requireAuth, requirePermission('question:update'), requireRole('teacher', 'school_admin')];

/** UI mengirim schoolId sebagai query, tes mengirim di body; terima keduanya. */
function inputOf(request: { query?: unknown; body?: unknown }): Record<string, unknown> {
  return { ...((request.query ?? {}) as Record<string, unknown>), ...((request.body ?? {}) as Record<string, unknown>) };
}

export async function registerPsychometricsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/psychometrics/assessments', { preHandler: teacher }, async (request) => {
    const query = request.query as { schoolId?: string };
    return listAssessments(ctxOf(request), query.schoolId);
  });

  app.post('/api/psychometrics/analyze', { preHandler: teacher }, async (request) => {
    const ctx = ctxOf(request);
    const input = validate(analyzeSchema, inputOf(request));
    const result = await analyzeAssessment(ctx, input);
    await audit({
      ctx,
      request,
      action: 'psychometrics:analyze',
      entity: 'assessment',
      entityId: input.assessmentId,
      after: {
        sampleSize: result.sampleSize,
        itemCount: result.itemCount,
        coefficient: result.coefficient,
      },
    });
    return result;
  });

  app.get('/api/psychometrics/items', { preHandler: teacher }, async (request) => {
    const input = validate(assessmentQuerySchema, request.query ?? {});
    return listItemAnalyses(ctxOf(request), {
      schoolId: input.schoolId,
      assessmentId: input.assessmentId,
      questionId: input.questionId,
    });
  });

  app.get('/api/psychometrics/items/:questionId/history', { preHandler: teacher }, async (request) => {
    const input = validate(assessmentQuerySchema, { ...(request.query ?? {}), ...(request.params ?? {}) });
    return listItemAnalyses(ctxOf(request), {
      schoolId: input.schoolId,
      assessmentId: input.assessmentId,
      questionId: input.questionId,
    });
  });

  app.get('/api/psychometrics/reliability', { preHandler: teacher }, async (request) => {
    const input = validate(assessmentQuerySchema, request.query ?? {});
    return listReliability(ctxOf(request), { schoolId: input.schoolId, assessmentId: input.assessmentId });
  });

  app.get('/api/psychometrics/hots', { preHandler: teacher }, async (request) => {
    const input = validate(assessmentQuerySchema, request.query ?? {});
    return hotsAnalysis(ctxOf(request), { schoolId: input.schoolId, assessmentId: input.assessmentId });
  });

  app.get('/api/psychometrics/authentic', { preHandler: teacher }, async (request) => {
    const input = validate(assessmentQuerySchema, request.query ?? {});
    return authenticAssessment(ctxOf(request), { schoolId: input.schoolId, assessmentId: input.assessmentId });
  });

  app.get('/api/psychometrics/rubrics', { preHandler: teacher }, async (request) => {
    const input = validate(rubricListSchema, request.query ?? {});
    return listRubrics(ctxOf(request), input);
  });

  app.post('/api/psychometrics/rubrics', { preHandler: rubricEditor }, async (request) => {
    const ctx = ctxOf(request);
    const input = validate(rubricCreateSchema, inputOf(request));
    const row = await createRubric(ctx, input);
    await audit({
      ctx,
      request,
      action: 'rubric:create',
      entity: 'scoring_rubric',
      entityId: row.id,
      after: row,
    });
    return row;
  });

  app.patch('/api/psychometrics/rubrics/:rubricId', { preHandler: rubricEditor }, async (request) => {
    const ctx = ctxOf(request);
    const { rubricId } = validate(rubricParamSchema, request.params ?? {});
    const input = validate(rubricUpdateSchema, inputOf(request));
    const row = await updateRubric(ctx, rubricId, input);
    await audit({
      ctx,
      request,
      action: 'rubric:update',
      entity: 'scoring_rubric',
      entityId: rubricId,
      after: row,
    });
    return row;
  });

  app.delete('/api/psychometrics/rubrics/:rubricId', { preHandler: rubricEditor }, async (request) => {
    const ctx = ctxOf(request);
    const { rubricId } = validate(rubricParamSchema, request.params ?? {});
    const query = request.query as { schoolId?: string };
    const row = await deleteRubric(ctx, rubricId, query.schoolId);
    await audit({
      ctx,
      request,
      action: 'rubric:delete',
      entity: 'scoring_rubric',
      entityId: rubricId,
      before: row,
    });
    return row;
  });

  app.get('/api/psychometrics/remedial', { preHandler: teacher }, async (request) => {
    const input = validate(remedialQuerySchema, request.query ?? {});
    return remedialRecommendations(ctxOf(request), input);
  });

  app.get('/api/psychometrics/history', { preHandler: teacher }, async (request) => {
    const query = request.query as { schoolId?: string };
    const ctx = ctxOf(request);
    const [assessmentRows, reliability] = await Promise.all([
      listAssessments(ctx, query.schoolId),
      reliabilityHistory(ctx, query.schoolId),
    ]);
    return { assessments: assessmentRows, reliability };
  });
}
