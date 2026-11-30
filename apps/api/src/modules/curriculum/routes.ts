import { and, eq, isNull, or } from 'drizzle-orm';
import {
  curricula,
  elements,
  learningObjectives,
  learningOutcomes,
  materials,
  phases,
  questionIndicators,
  subjects,
  tpMaterials,
} from '@ais/schema';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../../db/client.js';
import { validate } from '../../errors.js';
import { requireAuth, requirePermission, requireRole } from '../../middleware/rbac.js';
import { audit } from '../../services/audit.js';
import { resolveSchoolId } from '../../services/scope.js';
import { ctxOf } from '../../types.js';
import { createCrudRoutes } from '../master/crud.js';
import {
  cpCreateSchema,
  cpUpdateSchema,
  curriculumCreateSchema,
  curriculumUpdateSchema,
  indicatorCreateSchema,
  indicatorUpdateSchema,
  materialCreateSchema,
  materialUpdateSchema,
  phaseCreateSchema,
  phaseUpdateSchema,
  tpCreateSchema,
  tpMaterialSchema,
  tpUpdateSchema,
} from './schemas.js';

const curriculumPermissions = {
  read: 'curriculum:read',
  create: 'curriculum:create',
  update: 'curriculum:update',
  delete: 'curriculum:delete',
};

const superAdminWrites = {
  create: [requireRole('super_admin')],
  update: [requireRole('super_admin')],
  delete: [requireRole('super_admin')],
};

export async function registerCurriculumRoutes(app: FastifyInstance): Promise<void> {
  await app.register(
    createCrudRoutes({
      path: '/api/curricula',
      table: curricula as never,
      entity: 'curriculum',
      schoolScoped: true,
      includeGlobal: true,
      searchColumns: ['code', 'name'],
      createSchema: curriculumCreateSchema,
      updateSchema: curriculumUpdateSchema,
      permissions: curriculumPermissions,
    }),
  );

  await app.register(
    createCrudRoutes({
      path: '/api/phases',
      table: phases as never,
      entity: 'phase',
      schoolScoped: false,
      searchColumns: ['code', 'name'],
      createSchema: phaseCreateSchema,
      updateSchema: phaseUpdateSchema,
      permissions: curriculumPermissions,
      extraPreHandler: superAdminWrites,
    }),
  );

  await app.register(
    createCrudRoutes({
      path: '/api/learning-outcomes',
      table: learningOutcomes as never,
      entity: 'learning_outcome',
      schoolScoped: true,
      searchColumns: ['code', 'description'],
      createSchema: cpCreateSchema,
      updateSchema: cpUpdateSchema,
      permissions: curriculumPermissions,
    }),
  );

  await app.register(
    createCrudRoutes({
      path: '/api/learning-objectives',
      table: learningObjectives as never,
      entity: 'learning_objective',
      schoolScoped: true,
      searchColumns: ['code', 'description', 'indicator'],
      createSchema: tpCreateSchema,
      updateSchema: tpUpdateSchema,
      permissions: curriculumPermissions,
    }),
  );

  await app.register(
    createCrudRoutes({
      path: '/api/materials',
      table: materials as never,
      entity: 'material',
      schoolScoped: true,
      searchColumns: ['code', 'name'],
      createSchema: materialCreateSchema,
      updateSchema: materialUpdateSchema,
      permissions: curriculumPermissions,
    }),
  );

  await app.register(
    createCrudRoutes({
      path: '/api/question-indicators',
      table: questionIndicators as never,
      entity: 'question_indicator',
      schoolScoped: true,
      searchColumns: ['code', 'description'],
      createSchema: indicatorCreateSchema,
      updateSchema: indicatorUpdateSchema,
      permissions: curriculumPermissions,
    }),
  );

  app.get('/api/curriculum/map', { preHandler: [requireAuth, requirePermission('curriculum:read')] }, async (request) => {
    const ctx = ctxOf(request);
    const requested = (request.query as { schoolId?: string }).schoolId;
    const schoolId = resolveSchoolId(ctx, requested);
    const globalOrSchool = or(eq(curricula.schoolId, schoolId), isNull(curricula.schoolId))!;
    const schoolOnly = eq(learningOutcomes.schoolId, schoolId);

    const [curriculumRows, phaseRows, subjectRows, elementRows, cpRows, tpRows, materialRows, indicatorRows, tpMaterialRows] =
      await Promise.all([
        db.select().from(curricula).where(globalOrSchool),
        db.select().from(phases),
        db.select().from(subjects).where(eq(subjects.schoolId, schoolId)),
        db.select().from(elements),
        db.select().from(learningOutcomes).where(schoolOnly),
        db.select().from(learningObjectives).where(eq(learningObjectives.schoolId, schoolId)),
        db.select().from(materials).where(eq(materials.schoolId, schoolId)),
        db.select().from(questionIndicators).where(eq(questionIndicators.schoolId, schoolId)),
        db.select().from(tpMaterials),
      ]);

    return {
      curricula: curriculumRows,
      phases: phaseRows,
      subjects: subjectRows,
      elements: elementRows,
      outcomes: cpRows,
      objectives: tpRows,
      materials: materialRows,
      indicators: indicatorRows,
      tpMaterials: tpMaterialRows,
    };
  });

  app.post('/api/curriculum/tp-materials', { preHandler: [requireAuth, requirePermission('curriculum:update')] }, async (request) => {
    const ctx = ctxOf(request);
    const body = validate(tpMaterialSchema, request.body);
    await db.insert(tpMaterials).values(body).onConflictDoNothing();
    await audit({ ctx, request, action: 'tp_material:create', entity: 'tp_material', entityId: `${body.tpId}:${body.materialId}`, after: body });
    return { success: true };
  });

  app.delete('/api/curriculum/tp-materials', { preHandler: [requireAuth, requirePermission('curriculum:update')] }, async (request) => {
    const ctx = ctxOf(request);
    const query = z.object({ tpId: z.string().uuid(), materialId: z.string().uuid() }).parse(request.query);
    await db.delete(tpMaterials).where(and(eq(tpMaterials.tpId, query.tpId), eq(tpMaterials.materialId, query.materialId)));
    await audit({ ctx, request, action: 'tp_material:delete', entity: 'tp_material', entityId: `${query.tpId}:${query.materialId}` });
    return { success: true };
  });
}
