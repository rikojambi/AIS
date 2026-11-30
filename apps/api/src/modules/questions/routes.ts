import { and, desc, eq, ilike, isNull, or, sql, type SQL } from 'drizzle-orm';
import { questionBanks, questions, subjects } from '@ais/schema';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { db } from '../../db/client.js';
import { badRequest, validate } from '../../errors.js';
import { requireAuth, requirePermission } from '../../middleware/rbac.js';
import { audit } from '../../services/audit.js';
import { resolveSchoolId } from '../../services/scope.js';
import { ctxOf } from '../../types.js';
import { createCrudRoutes } from '../master/crud.js';
import { extractDocxParagraphs, parseQuestionDrafts } from './docx.js';
import {
  bankCreateSchema,
  bankUpdateSchema,
  docxCommitSchema,
  docxPreviewSchema,
  importSchema,
  listQuerySchema,
  questionCreateSchema,
  questionUpdateSchema,
} from './schemas.js';
import {
  createQuestion,
  duplicateQuestion,
  exportQuestions,
  importQuestions,
  requireQuestion,
  restoreRevision,
  serializeQuestion,
  serializeQuestions,
  softDeleteQuestion,
  toggleQuestionFlag,
  updateQuestion,
  type QuestionInput,
} from './service.js';

const permissions = {
  read: 'question:read',
  create: 'question:create',
  update: 'question:update',
  delete: 'question:delete',
};

const idParam = z.object({ id: z.string().uuid() });
const revisionParam = z.object({ id: z.string().uuid(), revisionId: z.string().uuid() });

async function assertBankSubject(data: Record<string, unknown>, request: FastifyRequest): Promise<Record<string, unknown>> {
  const ctx = ctxOf(request);
  const schoolId = resolveSchoolId(
    ctx,
    (request.query as { schoolId?: string }).schoolId ?? (data.schoolId as string | undefined),
  );
  const subjectId = data.subjectId as string | undefined;
  if (subjectId) {
    const [subject] = await db
      .select({ id: subjects.id })
      .from(subjects)
      .where(and(eq(subjects.id, subjectId), eq(subjects.schoolId, schoolId)))
      .limit(1);
    if (!subject) throw badRequest('Mata pelajaran tidak ditemukan di sekolah ini.');
  }
  return data;
}

export async function registerQuestionRoutes(app: FastifyInstance): Promise<void> {
  await app.register(
    createCrudRoutes({
      path: '/api/question-banks',
      table: questionBanks as never,
      entity: 'question_bank',
      schoolScoped: true,
      searchColumns: ['name', 'description'],
      createSchema: bankCreateSchema,
      updateSchema: bankUpdateSchema,
      permissions,
      beforeCreate: assertBankSubject,
      beforeUpdate: assertBankSubject,
    }),
  );

  app.get('/api/questions', { preHandler: [requireAuth, requirePermission(permissions.read)] }, async (request) => {
    const ctx = ctxOf(request);
    const query = listQuerySchema.parse(request.query);
    const schoolId = resolveSchoolId(ctx, query.schoolId);
    const conditions: SQL[] = [eq(questions.schoolId, schoolId), isNull(questions.deletedAt)];
    if (query.bankId) conditions.push(eq(questions.bankId, query.bankId));
    if (query.subjectId) conditions.push(eq(questions.subjectId, query.subjectId));
    if (query.tpId) conditions.push(eq(questions.tpId, query.tpId));
    if (query.type) conditions.push(eq(questions.type, query.type));
    conditions.push(eq(questions.isArchived, query.isArchived === 'true'));
    if (query.isFavorite) conditions.push(eq(questions.isFavorite, query.isFavorite === 'true'));
    if (query.search) {
      conditions.push(or(ilike(questions.stem, `%${query.search}%`), ilike(questions.stimulus, `%${query.search}%`))!);
    }
    const where = and(...conditions);
    const rows = await db
      .select()
      .from(questions)
      .where(where)
      .orderBy(desc(questions.createdAt))
      .limit(query.perPage)
      .offset((query.page - 1) * query.perPage);
    const [countRow] = await db.select({ count: sql<number>`count(*)::int` }).from(questions).where(where);
    const total = countRow?.count ?? 0;
    return {
      items: await serializeQuestions(rows),
      meta: {
        page: query.page,
        perPage: query.perPage,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.perPage)),
      },
    };
  });

  app.get('/api/questions/export', { preHandler: [requireAuth, requirePermission(permissions.read)] }, async (request) => {
    const ctx = ctxOf(request);
    const query = z.object({ schoolId: z.string().uuid().optional(), bankId: z.string().uuid().optional() }).parse(request.query);
    return exportQuestions(resolveSchoolId(ctx, query.schoolId), query.bankId);
  });

  app.get('/api/questions/:id', { preHandler: [requireAuth, requirePermission(permissions.read)] }, async (request) => {
    const ctx = ctxOf(request);
    const { id } = idParam.parse(request.params);
    const requested = (request.query as { schoolId?: string }).schoolId;
    const row = await requireQuestion(id, resolveSchoolId(ctx, requested));
    return serializeQuestion(row.id);
  });

  app.post('/api/questions', { preHandler: [requireAuth, requirePermission(permissions.create)] }, async (request) => {
    const ctx = ctxOf(request);
    const input = validate(questionCreateSchema, request.body);
    const schoolId = resolveSchoolId(ctx, (request.query as { schoolId?: string }).schoolId);
    const created = await createQuestion(input, schoolId, ctx.userId);
    await audit({
      ctx,
      request,
      action: 'question:create',
      entity: 'question',
      entityId: created.id,
      after: { type: input.type, stem: input.stem, bankId: input.bankId, tpId: input.tpId },
    });
    return serializeQuestion(created.id);
  });

  app.patch('/api/questions/:id', { preHandler: [requireAuth, requirePermission(permissions.update)] }, async (request) => {
    const ctx = ctxOf(request);
    const { id } = idParam.parse(request.params);
    const requested = (request.query as { schoolId?: string }).schoolId;
    const schoolId = resolveSchoolId(ctx, requested);
    const patch = validate(questionUpdateSchema, request.body);
    const updated = await updateQuestion(id, patch, schoolId, ctx.userId);
    await audit({ ctx, request, action: 'question:update', entity: 'question', entityId: id, after: { version: updated.version } });
    return serializeQuestion(id);
  });

  app.delete('/api/questions/:id', { preHandler: [requireAuth, requirePermission(permissions.delete)] }, async (request) => {
    const ctx = ctxOf(request);
    const { id } = idParam.parse(request.params);
    const requested = (request.query as { schoolId?: string }).schoolId;
    const schoolId = resolveSchoolId(ctx, requested);
    const before = await requireQuestion(id, schoolId);
    await softDeleteQuestion(id, schoolId);
    await audit({ ctx, request, action: 'question:delete', entity: 'question', entityId: id, before: { stem: before.stem } });
    return { success: true };
  });

  app.post('/api/questions/:id/duplicate', { preHandler: [requireAuth, requirePermission(permissions.create)] }, async (request) => {
    const ctx = ctxOf(request);
    const { id } = idParam.parse(request.params);
    const schoolId = resolveSchoolId(ctx, (request.query as { schoolId?: string }).schoolId);
    const copy = await duplicateQuestion(id, schoolId, ctx.userId);
    await audit({ ctx, request, action: 'question:duplicate', entity: 'question', entityId: copy.id, after: { sourceId: id } });
    return serializeQuestion(copy.id);
  });

  app.post('/api/questions/:id/archive', { preHandler: [requireAuth, requirePermission(permissions.update)] }, async (request) => {
    const ctx = ctxOf(request);
    const { id } = idParam.parse(request.params);
    const schoolId = resolveSchoolId(ctx, (request.query as { schoolId?: string }).schoolId);
    const body = z.object({ isArchived: z.boolean() }).parse(request.body ?? {});
    const before = await requireQuestion(id, schoolId);
    await db.update(questions).set({ isArchived: body.isArchived, updatedAt: new Date() }).where(eq(questions.id, id));
    await audit({
      ctx,
      request,
      action: body.isArchived ? 'question:archive' : 'question:unarchive',
      entity: 'question',
      entityId: id,
      before: { isArchived: before.isArchived },
      after: { isArchived: body.isArchived },
    });
    return serializeQuestion(id);
  });

  app.post('/api/questions/:id/favorite', { preHandler: [requireAuth, requirePermission(permissions.update)] }, async (request) => {
    const ctx = ctxOf(request);
    const { id } = idParam.parse(request.params);
    const schoolId = resolveSchoolId(ctx, (request.query as { schoolId?: string }).schoolId);
    const updated = await toggleQuestionFlag(id, schoolId, 'isFavorite');
    await audit({ ctx, request, action: 'question:favorite', entity: 'question', entityId: id, after: { isFavorite: updated.isFavorite } });
    return updated;
  });

  app.get('/api/questions/:id/revisions', { preHandler: [requireAuth, requirePermission(permissions.read)] }, async (request) => {
    const ctx = ctxOf(request);
    const { id } = idParam.parse(request.params);
    const schoolId = resolveSchoolId(ctx, (request.query as { schoolId?: string }).schoolId);
    return (await serializeQuestion(id)).revisions;
  });

  app.post(
    '/api/questions/:id/revisions/:revisionId/restore',
    { preHandler: [requireAuth, requirePermission(permissions.update)] },
    async (request) => {
      const ctx = ctxOf(request);
      const { id, revisionId } = revisionParam.parse(request.params);
      const schoolId = resolveSchoolId(ctx, (request.query as { schoolId?: string }).schoolId);
      const restored = await restoreRevision(id, revisionId, schoolId, ctx.userId);
      await audit({ ctx, request, action: 'question:revision_restore', entity: 'question', entityId: id, after: { version: restored.version } });
      return serializeQuestion(id);
    },
  );

  app.post('/api/questions/import', { preHandler: [requireAuth, requirePermission(permissions.create)] }, async (request) => {
    const ctx = ctxOf(request);
    const body = validate(importSchema, request.body);
    const schoolId = resolveSchoolId(ctx, (request.query as { schoolId?: string }).schoolId);
    const result = await importQuestions(body.items as QuestionInput[], schoolId, ctx.userId);
    await audit({ ctx, request, action: 'question:import', entity: 'question', after: { count: result.created } });
    return result;
  });

  app.post('/api/questions/import/docx', { preHandler: [requireAuth, requirePermission(permissions.create)] }, async (request) => {
    const body = validate(docxPreviewSchema, request.body);
    const paragraphs = extractDocxParagraphs(body.contentBase64);
    const items = parseQuestionDrafts(paragraphs);
    return { filename: body.filename, paragraphCount: paragraphs.length, items };
  });

  app.post('/api/questions/import/docx/commit', { preHandler: [requireAuth, requirePermission(permissions.create)] }, async (request) => {
    const ctx = ctxOf(request);
    const body = validate(docxCommitSchema, request.body);
    const schoolId = resolveSchoolId(ctx, (request.query as { schoolId?: string }).schoolId);
    const items: QuestionInput[] = body.items.map((draft) => ({
      bankId: body.bankId,
      tpId: body.tpId,
      indicatorId: body.indicatorId ?? null,
      subjectId: body.subjectId,
      type: draft.type,
      stem: draft.stem,
      stimulus: draft.stimulus ?? null,
      cognitiveLevel: draft.cognitiveLevel ?? body.cognitiveLevel,
      knowledgeDimension: null,
      difficultyPlanned: null,
      contextType: null,
      weight: draft.weight,
      rubric: (draft.rubric ?? null) as QuestionInput['rubric'],
      explanation: draft.explanation ?? null,
      feedback: null,
      tags: [],
      isFavorite: false,
      isArchived: false,
      options: draft.options?.map((option) => ({
        label: option.label,
        content: option.content,
        isCorrect: option.isCorrect,
        score: null,
        feedback: null,
        orderIndex: option.orderIndex,
      })),
      pairs: draft.pairs,
      changeNote: 'Diimpor dari DOCX',
    }));
    const result = await importQuestions(items, schoolId, ctx.userId);
    await audit({
      ctx,
      request,
      action: 'question:docx_import',
      entity: 'question',
      after: { count: result.created, filename: 'docx' },
    });
    return result;
  });
}
