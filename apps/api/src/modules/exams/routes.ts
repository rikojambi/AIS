import { eq } from 'drizzle-orm';
import { assessmentParticipants } from '@ais/schema';
import { z } from 'zod';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { db } from '../../db/client.js';
import { AppError, notFound, validate } from '../../errors.js';
import { requireAuth, requirePermission } from '../../middleware/rbac.js';
import { audit } from '../../services/audit.js';
import { resolveSchoolId } from '../../services/scope.js';
import { ctxOf } from '../../types.js';
import {
  acknowledgeWarning,
  addParticipants,
  assessmentEvents,
  assessmentWarnings,
  availableAssessments,
  createAssessment,
  createBlueprint,
  deleteAssessment,
  deleteBlueprint,
  finishSession,
  generateQuestions,
  getAssessmentDetail,
  getSession,
  heartbeat,
  listAssessments,
  listAssessmentQuestions,
  listParticipants,
  listResults,
  manualScore,
  monitorOverview,
  publishAssessment,
  publishResults,
  recordEvents,
  removeAssessmentQuestion,
  removeParticipant,
  setAssessmentQuestions,
  startSession,
  studentResult,
  terminateSession,
  syncAnswers,
  updateAssessment,
  updateBlueprint,
  updateParticipant,
} from './service.js';
import {
  assessmentCreateSchema,
  assessmentListSchema,
  assessmentUpdateSchema,
  blueprintCreateSchema,
  blueprintUpdateSchema,
  examEventsSchema,
  examStartSchema,
  examSyncSchema,
  generateSchema,
  manualScoreSchema,
  participantsSchema,
  participantUpdateSchema,
  publishResultsSchema,
  setQuestionsSchema,
} from './schemas.js';

const idParam = z.object({ id: z.string().uuid() });
const blueprintParam = z.object({ id: z.string().uuid(), blueprintId: z.string().uuid() });
const assessmentQuestionParam = z.object({ id: z.string().uuid(), questionId: z.string().uuid() });
const sessionParam = z.object({ sessionId: z.string().uuid() });
const assessmentParam = z.object({ assessmentId: z.string().uuid() });
const warningParam = z.object({ warningId: z.string().uuid() });
const terminateParam = z.object({ id: z.string().uuid(), sessionId: z.string().uuid() });
const terminateSchema = z.object({ reason: z.string().min(3).max(500).default('Pengawas menghentikan sesi ujian.') });

function requestedSchool(request: FastifyRequest): string | undefined {
  return (request.query as { schoolId?: string }).schoolId;
}

function tokenOf(request: FastifyRequest): string | undefined {
  const value = request.headers['x-exam-token'];
  return typeof value === 'string' ? value : undefined;
}

export async function registerExamRoutes(app: FastifyInstance): Promise<void> {
  /* ---------------- Asesmen (guru/admin) ---------------- */

  app.get('/api/assessments', { preHandler: [requireAuth, requirePermission('assessment:read')] }, async (request) => {
    const ctx = ctxOf(request);
    const query = validate(assessmentListSchema, request.query);
    return listAssessments(resolveSchoolId(ctx, query.schoolId), query);
  });

  app.post('/api/assessments', { preHandler: [requireAuth, requirePermission('assessment:create')] }, async (request) => {
    const ctx = ctxOf(request);
    const input = validate(assessmentCreateSchema, request.body);
    const schoolId = resolveSchoolId(ctx, requestedSchool(request));
    const row = await createAssessment(input, schoolId, ctx.userId);
    await audit({ ctx, request, action: 'assessment:create', entity: 'assessment', entityId: row.id, after: { name: row.name, mode: row.mode } });
    return row;
  });

  app.get('/api/assessments/:id', { preHandler: [requireAuth, requirePermission('assessment:read')] }, async (request) => {
    const ctx = ctxOf(request);
    const { id } = idParam.parse(request.params);
    return getAssessmentDetail(id, resolveSchoolId(ctx, requestedSchool(request)));
  });

  app.patch('/api/assessments/:id', { preHandler: [requireAuth, requirePermission('assessment:update')] }, async (request) => {
    const ctx = ctxOf(request);
    const { id } = idParam.parse(request.params);
    const patch = validate(assessmentUpdateSchema, request.body);
    const schoolId = resolveSchoolId(ctx, requestedSchool(request));
    const row = await updateAssessment(id, patch, schoolId);
    await audit({ ctx, request, action: 'assessment:update', entity: 'assessment', entityId: id, after: patch });
    return row;
  });

  app.delete('/api/assessments/:id', { preHandler: [requireAuth, requirePermission('assessment:delete')] }, async (request) => {
    const ctx = ctxOf(request);
    const { id } = idParam.parse(request.params);
    const schoolId = resolveSchoolId(ctx, requestedSchool(request));
    const before = await getAssessmentDetail(id, schoolId);
    await deleteAssessment(id, schoolId);
    await audit({ ctx, request, action: 'assessment:delete', entity: 'assessment', entityId: id, before: { name: before.name } });
    return { success: true };
  });

  app.post('/api/assessments/:id/publish', { preHandler: [requireAuth, requirePermission('assessment:update')] }, async (request) => {
    const ctx = ctxOf(request);
    const { id } = idParam.parse(request.params);
    const body = validate(z.object({ isPublished: z.boolean() }), request.body);
    const result = await publishAssessment(id, body.isPublished, resolveSchoolId(ctx, requestedSchool(request)));
    await audit({ ctx, request, action: body.isPublished ? 'assessment:publish' : 'assessment:unpublish', entity: 'assessment', entityId: id });
    return result;
  });

  app.get('/api/assessments/:id/blueprints', { preHandler: [requireAuth, requirePermission('assessment:read')] }, async (request) => {
    const ctx = ctxOf(request);
    const { id } = idParam.parse(request.params);
    return (await getAssessmentDetail(id, resolveSchoolId(ctx, requestedSchool(request)))).blueprints;
  });

  app.post('/api/assessments/:id/blueprints', { preHandler: [requireAuth, requirePermission('assessment:update')] }, async (request) => {
    const ctx = ctxOf(request);
    const { id } = idParam.parse(request.params);
    const input = validate(blueprintCreateSchema, request.body);
    const row = await createBlueprint(id, input, resolveSchoolId(ctx, requestedSchool(request)));
    await audit({ ctx, request, action: 'assessment:blueprint_create', entity: 'assessment', entityId: id, after: row });
    return row;
  });

  app.patch('/api/assessments/:id/blueprints/:blueprintId', { preHandler: [requireAuth, requirePermission('assessment:update')] }, async (request) => {
    const ctx = ctxOf(request);
    const { id, blueprintId } = blueprintParam.parse(request.params);
    const patch = validate(blueprintUpdateSchema, request.body);
    const row = await updateBlueprint(id, blueprintId, patch, resolveSchoolId(ctx, requestedSchool(request)));
    await audit({ ctx, request, action: 'assessment:blueprint_update', entity: 'assessment', entityId: id, after: patch });
    return row;
  });

  app.delete('/api/assessments/:id/blueprints/:blueprintId', { preHandler: [requireAuth, requirePermission('assessment:update')] }, async (request) => {
    const ctx = ctxOf(request);
    const { id, blueprintId } = blueprintParam.parse(request.params);
    await deleteBlueprint(id, blueprintId, resolveSchoolId(ctx, requestedSchool(request)));
    await audit({ ctx, request, action: 'assessment:blueprint_delete', entity: 'assessment', entityId: id, before: { blueprintId } });
    return { success: true };
  });

  app.get('/api/assessments/:id/questions', { preHandler: [requireAuth, requirePermission('assessment:read')] }, async (request) => {
    const ctx = ctxOf(request);
    const { id } = idParam.parse(request.params);
    return listAssessmentQuestions(id, resolveSchoolId(ctx, requestedSchool(request)));
  });

  app.post('/api/assessments/:id/questions', { preHandler: [requireAuth, requirePermission('assessment:update')] }, async (request) => {
    const ctx = ctxOf(request);
    const { id } = idParam.parse(request.params);
    const input = validate(setQuestionsSchema, request.body);
    const rows = await setAssessmentQuestions(id, input, resolveSchoolId(ctx, requestedSchool(request)));
    await audit({ ctx, request, action: 'assessment:questions_set', entity: 'assessment', entityId: id, after: { count: rows.length, replace: input.replace } });
    return rows;
  });

  app.delete('/api/assessments/:id/questions/:questionId', { preHandler: [requireAuth, requirePermission('assessment:update')] }, async (request) => {
    const ctx = ctxOf(request);
    const { id, questionId } = assessmentQuestionParam.parse(request.params);
    await removeAssessmentQuestion(id, questionId, resolveSchoolId(ctx, requestedSchool(request)));
    await audit({ ctx, request, action: 'assessment:question_remove', entity: 'assessment', entityId: id, before: { questionId } });
    return { success: true };
  });

  app.post('/api/assessments/:id/generate', { preHandler: [requireAuth, requirePermission('assessment:update')] }, async (request) => {
    const ctx = ctxOf(request);
    const { id } = idParam.parse(request.params);
    const input = validate(generateSchema, request.body ?? {});
    const rows = await generateQuestions(id, input, resolveSchoolId(ctx, requestedSchool(request)));
    await audit({ ctx, request, action: 'assessment:questions_generate', entity: 'assessment', entityId: id, after: { count: rows.length } });
    return rows;
  });

  app.get('/api/assessments/:id/participants', { preHandler: [requireAuth, requirePermission('assessment:read')] }, async (request) => {
    const ctx = ctxOf(request);
    const { id } = idParam.parse(request.params);
    return listParticipants(id, resolveSchoolId(ctx, requestedSchool(request)));
  });

  app.post('/api/assessments/:id/participants', { preHandler: [requireAuth, requirePermission('assessment:update')] }, async (request) => {
    const ctx = ctxOf(request);
    const { id } = idParam.parse(request.params);
    const input = validate(participantsSchema, request.body);
    const result = await addParticipants(id, input, resolveSchoolId(ctx, requestedSchool(request)));
    await audit({ ctx, request, action: 'assessment:participants_add', entity: 'assessment', entityId: id, after: result });
    return result;
  });

  app.patch('/api/assessment-participants/:participantId', { preHandler: [requireAuth, requirePermission('assessment:update')] }, async (request) => {
    const ctx = ctxOf(request);
    const participantId = z.string().uuid().parse((request.params as { participantId: string }).participantId);
    const patch = validate(participantUpdateSchema, request.body);
    const { assessmentId } = await findParticipantAssessment(participantId);
    const row = await updateParticipant(assessmentId, participantId, patch, resolveSchoolId(ctx, requestedSchool(request)));
    await audit({ ctx, request, action: 'assessment:participant_update', entity: 'assessment_participant', entityId: participantId, after: patch });
    return row;
  });

  app.delete('/api/assessment-participants/:participantId', { preHandler: [requireAuth, requirePermission('assessment:update')] }, async (request) => {
    const ctx = ctxOf(request);
    const participantId = z.string().uuid().parse((request.params as { participantId: string }).participantId);
    const { assessmentId } = await findParticipantAssessment(participantId);
    await removeParticipant(assessmentId, participantId, resolveSchoolId(ctx, requestedSchool(request)));
    await audit({ ctx, request, action: 'assessment:participant_remove', entity: 'assessment_participant', entityId: participantId });
    return { success: true };
  });

  app.get('/api/assessments/:id/results', { preHandler: [requireAuth, requirePermission('assessment:read')] }, async (request) => {
    const ctx = ctxOf(request);
    const { id } = idParam.parse(request.params);
    return listResults(id, resolveSchoolId(ctx, requestedSchool(request)));
  });

  app.post('/api/assessments/:id/results/publish', { preHandler: [requireAuth, requirePermission('assessment:update')] }, async (request) => {
    const ctx = ctxOf(request);
    const { id } = idParam.parse(request.params);
    const body = validate(publishResultsSchema, request.body);
    const result = await publishResults(id, body.published, resolveSchoolId(ctx, requestedSchool(request)));
    await audit({ ctx, request, action: body.published ? 'assessment:results_publish' : 'assessment:results_unpublish', entity: 'assessment', entityId: id });
    return result;
  });

  app.post('/api/assessment-participants/:participantId/manual-score', { preHandler: [requireAuth, requirePermission('assessment:update')] }, async (request) => {
    const ctx = ctxOf(request);
    const participantId = z.string().uuid().parse((request.params as { participantId: string }).participantId);
    const input = validate(manualScoreSchema, request.body);
    const { assessmentId } = await findParticipantAssessment(participantId);
    const result = await manualScore(assessmentId, participantId, input, resolveSchoolId(ctx, requestedSchool(request)), ctx.userId);
    await audit({ ctx, request, action: 'assessment:manual_score', entity: 'assessment_participant', entityId: participantId, after: { questionId: input.questionId, score: input.score } });
    return result;
  });

  app.get('/api/assessments/:id/events', { preHandler: [requireAuth, requirePermission('exam:monitor')] }, async (request) => {
    const ctx = ctxOf(request);
    const { id } = idParam.parse(request.params);
    return assessmentEvents(id, resolveSchoolId(ctx, requestedSchool(request)));
  });

  app.get('/api/assessments/:id/monitor', { preHandler: [requireAuth, requirePermission('exam:monitor')] }, async (request) => {
    const ctx = ctxOf(request);
    const { id } = idParam.parse(request.params);
    return monitorOverview(id, resolveSchoolId(ctx, requestedSchool(request)));
  });

  app.get('/api/assessments/:id/warnings', { preHandler: [requireAuth, requirePermission('exam:monitor')] }, async (request) => {
    const ctx = ctxOf(request);
    const { id } = idParam.parse(request.params);
    const query = validate(z.object({ limit: z.coerce.number().int().min(1).max(500).default(200) }), request.query);
    return assessmentWarnings(id, resolveSchoolId(ctx, requestedSchool(request)), query.limit);
  });

  app.post('/api/exam-warnings/:warningId/acknowledge', { preHandler: [requireAuth, requirePermission('exam:manage')] }, async (request) => {
    const ctx = ctxOf(request);
    const { warningId } = warningParam.parse(request.params);
    const row = await acknowledgeWarning(warningId, resolveSchoolId(ctx, requestedSchool(request)), ctx.userId);
    await audit({ ctx, request, action: 'exam:warning_ack', entity: 'exam_warning', entityId: warningId, after: { acknowledgedAt: row.acknowledgedAt } });
    return row;
  });

  app.post('/api/assessments/:id/sessions/:sessionId/terminate', { preHandler: [requireAuth, requirePermission('exam:manage')] }, async (request) => {
    const ctx = ctxOf(request);
    const { id, sessionId } = terminateParam.parse(request.params);
    const body = validate(terminateSchema, request.body ?? {});
    const result = await terminateSession(id, sessionId, resolveSchoolId(ctx, requestedSchool(request)), ctx.userId, body.reason);
    await audit({ ctx, request, action: 'exam:session_terminate', entity: 'exam_session', entityId: sessionId, after: { reason: body.reason } });
    return result;
  });

  /* ---------------- Antarmuka siswa ---------------- */

  app.get('/api/exam/available', { preHandler: [requireAuth, requirePermission('exam:take')] }, async (request) => {
    return availableAssessments(ctxOf(request));
  });

  app.post('/api/exam/:assessmentId/start', { preHandler: [requireAuth, requirePermission('exam:take')] }, async (request) => {
    const ctx = ctxOf(request);
    const { assessmentId } = assessmentParam.parse(request.params);
    const input = validate(examStartSchema, request.body ?? {});
    let result;
    try {
      result = await startSession(ctx, assessmentId, { ...input, ip: request.ip });
    } catch (error) {
      const ruleCode =
        error instanceof AppError && typeof error.details === 'object' && error.details !== null
          ? (error.details as { ruleCode?: unknown }).ruleCode
          : undefined;
      if (ruleCode === 'seb_key_mismatch') {
        await audit({
          ctx,
          request,
          action: 'exam:kiosk_reject',
          entity: 'assessment',
          entityId: assessmentId,
          before: { ruleCode },
        }).catch(() => undefined);
      }
      throw error;
    }
    await audit({ ctx, request, action: result.resumed ? 'exam:resume' : 'exam:start', entity: 'exam_session', entityId: result.session.id });
    return result;
  });

  app.get('/api/exam/sessions/:sessionId', { preHandler: [requireAuth, requirePermission('exam:take')] }, async (request) => {
    const ctx = ctxOf(request);
    const { sessionId } = sessionParam.parse(request.params);
    return getSession(ctx, sessionId, tokenOf(request));
  });

  app.post('/api/exam/sessions/:sessionId/heartbeat', { preHandler: [requireAuth, requirePermission('exam:take')] }, async (request) => {
    const ctx = ctxOf(request);
    const { sessionId } = sessionParam.parse(request.params);
    return heartbeat(ctx, sessionId, tokenOf(request));
  });

  app.post('/api/exam/sessions/:sessionId/answers', { preHandler: [requireAuth, requirePermission('exam:take')] }, async (request) => {
    const ctx = ctxOf(request);
    const { sessionId } = sessionParam.parse(request.params);
    const input = validate(examSyncSchema, request.body);
    return syncAnswers(ctx, sessionId, input, tokenOf(request));
  });

  app.post('/api/exam/sessions/:sessionId/events', { preHandler: [requireAuth, requirePermission('exam:take')] }, async (request) => {
    const ctx = ctxOf(request);
    const { sessionId } = sessionParam.parse(request.params);
    const input = validate(examEventsSchema, request.body);
    const result = await recordEvents(ctx, sessionId, input, tokenOf(request));
    if (result.warnings.length) {
      await audit({
        ctx,
        request,
        action: 'exam:warning_create',
        entity: 'exam_session',
        entityId: sessionId,
        after: result.warnings,
      });
    }
    return result;
  });

  app.post('/api/exam/sessions/:sessionId/finish', { preHandler: [requireAuth, requirePermission('exam:take')] }, async (request) => {
    const ctx = ctxOf(request);
    const { sessionId } = sessionParam.parse(request.params);
    const result = await finishSession(ctx, sessionId, tokenOf(request));
    await audit({ ctx, request, action: 'exam:finish', entity: 'exam_session', entityId: sessionId });
    return result;
  });

  app.get('/api/exam/results/:assessmentId', { preHandler: [requireAuth, requirePermission('exam:take')] }, async (request) => {
    const ctx = ctxOf(request);
    const { assessmentId } = assessmentParam.parse(request.params);
    return studentResult(ctx, assessmentId);
  });
}

/** Pemetaan peserta → asesmen tanpa bergantung pada relasi Drizzle. */
async function findParticipantAssessment(participantId: string): Promise<{ assessmentId: string }> {
  const [row] = await db
    .select({ assessmentId: assessmentParticipants.assessmentId })
    .from(assessmentParticipants)
    .where(eq(assessmentParticipants.id, participantId))
    .limit(1);
  if (!row) throw notFound('Peserta');
  return row;
}
