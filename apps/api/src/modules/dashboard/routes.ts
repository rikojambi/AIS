import { and, count, desc, eq, isNull, or, type SQL } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import {
  assessments,
  auditLogs,
  classes,
  learningObjectives,
  questions,
  schools,
  students,
  subjects,
  teachers,
  users,
} from '@ais/schema';
import type { FastifyInstance } from 'fastify';
import { db } from '../../db/client.js';
import { requireAuth } from '../../middleware/rbac.js';
import { optionalSchoolId } from '../../services/scope.js';
import { ctxOf } from '../../types.js';

async function countRows(table: PgTable, where?: SQL): Promise<number> {
  const [row] = await db.select({ value: count() }).from(table).where(where);
  return Number(row?.value ?? 0);
}

function combine(...conditions: Array<SQL | undefined>): SQL | undefined {
  const list = conditions.filter((c): c is SQL => Boolean(c));
  if (!list.length) return undefined;
  return list.reduce((a, b) => and(a, b)!);
}

export async function registerDashboardRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/dashboard/summary', { preHandler: requireAuth }, async (request) => {
    const ctx = ctxOf(request);
    const schoolId = optionalSchoolId(ctx, (request.query as { schoolId?: string }).schoolId);
    const activeUserWhere = combine(
      schoolId ? eq(users.schoolId, schoolId) : undefined,
      isNull(users.deletedAt),
    );

    const [
      studentCount,
      teacherCount,
      classCount,
      subjectCount,
      tpCount,
      questionCount,
      assessmentCount,
      activeUserCount,
    ] = await Promise.all([
      countRows(students, schoolId ? eq(students.schoolId, schoolId) : undefined),
      countRows(teachers, schoolId ? eq(teachers.schoolId, schoolId) : undefined),
      countRows(classes, schoolId ? eq(classes.schoolId, schoolId) : undefined),
      countRows(subjects, schoolId ? eq(subjects.schoolId, schoolId) : undefined),
      countRows(learningObjectives, schoolId ? eq(learningObjectives.schoolId, schoolId) : undefined),
      countRows(questions, schoolId ? eq(questions.schoolId, schoolId) : undefined),
      countRows(assessments, schoolId ? eq(assessments.schoolId, schoolId) : undefined),
      countRows(users, activeUserWhere),
    ]);

    const schoolCount = ctx.isSuperAdmin ? await countRows(schools) : schoolId ? 1 : 0;

    const recentAudit = await db
      .select({
        id: auditLogs.id,
        action: auditLogs.action,
        entity: auditLogs.entity,
        actorUsername: auditLogs.actorUsername,
        createdAt: auditLogs.createdAt,
      })
      .from(auditLogs)
      .where(
        schoolId ? or(eq(auditLogs.schoolId, schoolId), isNull(auditLogs.schoolId)) : undefined,
      )
      .orderBy(desc(auditLogs.createdAt))
      .limit(8);

    return {
      schoolId,
      counts: {
        schools: schoolCount,
        students: studentCount,
        teachers: teacherCount,
        classes: classCount,
        subjects: subjectCount,
        learningObjectives: tpCount,
        questions: questionCount,
        assessments: assessmentCount,
        activeUsers: activeUserCount,
      },
      recentAudit,
      role: ctx.roles,
    };
  });
}
