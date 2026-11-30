import { randomBytes } from 'node:crypto';
import { hash } from 'bcryptjs';
import { and, desc, eq, ilike, isNull, or, sql } from 'drizzle-orm';
import {
  classMembers,
  classes,
  roles as rolesTable,
  students,
  teachers,
  userRoles,
  users,
} from '@ais/schema';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { db } from '../../db/client.js';
import { badRequest, conflict, hasDatabaseCode, notFound, validate } from '../../errors.js';
import { requireAuth, requirePermission } from '../../middleware/rbac.js';
import { audit } from '../../services/audit.js';
import { resolveSchoolId } from '../../services/scope.js';
import { ctxOf } from '../../types.js';
import {
  resetPasswordSchema,
  studentCreateSchema,
  studentUpdateSchema,
  teacherCreateSchema,
  teacherUpdateSchema,
} from './schemas.js';

const listQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce.number().int().min(1).max(200).default(20),
  search: z.string().max(120).optional(),
  schoolId: z.string().uuid().optional(),
  classId: z.string().uuid().optional(),
});
const idParam = z.object({ id: z.string().uuid() });
const userIdParam = z.object({ id: z.string().uuid() });

async function roleId(name: string): Promise<string> {
  const role = await db.query.roles.findFirst({ where: eq(rolesTable.name, name) });
  if (!role) throw badRequest(`Role ${name} belum tersedia. Jalankan seed database.`);
  return role.id;
}

function generatedPassword(): string {
  return `Ais${randomBytes(6).toString('base64url')}!`;
}

function isUnique(error: unknown): boolean {
  return hasDatabaseCode(error, '23505');
}

export const peopleRoutes: FastifyPluginAsync = async (app) => {
  app.get('/api/students', { preHandler: [requireAuth, requirePermission('user:read')] }, async (request) => {
    const query = listQuery.parse(request.query);
    const ctx = ctxOf(request);
    const schoolId = resolveSchoolId(ctx, query.schoolId);
    const conditions = [eq(students.schoolId, schoolId), isNull(users.deletedAt)];
    if (query.classId) conditions.push(eq(students.classId, query.classId));
    if (query.search) {
      conditions.push(
        or(
          ilike(students.nisn, `%${query.search}%`),
          ilike(users.fullName, `%${query.search}%`),
          ilike(users.username, `%${query.search}%`),
        )!,
      );
    }
    const where = and(...conditions);
    const rows = await db
      .select({
        id: students.id,
        schoolId: students.schoolId,
        userId: students.userId,
        nisn: students.nisn,
        classId: students.classId,
        className: classes.name,
        status: students.status,
        username: users.username,
        fullName: users.fullName,
        email: users.email,
        isActive: users.isActive,
        createdAt: users.createdAt,
      })
      .from(students)
      .innerJoin(users, eq(students.userId, users.id))
      .leftJoin(classes, eq(students.classId, classes.id))
      .where(where)
      .orderBy(desc(users.createdAt))
      .limit(query.perPage)
      .offset((query.page - 1) * query.perPage);
    const [count] = await db
      .select({ value: sql<number>`count(*)::int` })
      .from(students)
      .innerJoin(users, eq(students.userId, users.id))
      .where(where);
    return {
      items: rows,
      meta: {
        page: query.page,
        perPage: query.perPage,
        total: count?.value ?? 0,
        totalPages: Math.max(1, Math.ceil((count?.value ?? 0) / query.perPage)),
      },
    };
  });

  app.post('/api/students', { preHandler: [requireAuth, requirePermission('user:create')] }, async (request) => {
    const ctx = ctxOf(request);
    const body = validate(studentCreateSchema, request.body);
    const schoolId = resolveSchoolId(ctx, (request.query as { schoolId?: string }).schoolId);
    const password = body.password || generatedPassword();
    const passwordHash = await hash(password, 12);
    const studentRoleId = await roleId('student');

    try {
      const result = await db.transaction(async (tx) => {
        const [user] = await tx
          .insert(users)
          .values({
            username: body.username,
            email: body.email || `${body.username}@ais.local`,
            passwordHash,
            fullName: body.fullName,
            schoolId,
            mustChangePassword: !body.password,
          })
          .returning();
        const [student] = await tx
          .insert(students)
          .values({
            userId: user!.id,
            schoolId,
            nisn: body.nisn,
            classId: body.classId ?? null,
            enrollmentDate: body.enrollmentDate ?? null,
            status: body.status,
          })
          .returning();
        await tx.insert(userRoles).values({ userId: user!.id, roleId: studentRoleId, schoolId });
        if (body.classId) {
          const year = await tx.query.classes.findFirst({ where: eq(classes.id, body.classId) });
          await tx.insert(classMembers).values({
            schoolId,
            classId: body.classId,
            studentId: student!.id,
            academicYearId: year!.academicYearId,
          });
        }
        return { user: user!, student: student! };
      });
      await audit({
        ctx,
        request,
        action: 'student:create',
        entity: 'student',
        entityId: result.student.id,
        after: { student: result.student, username: result.user.username },
      });
      return { ...result.student, username: result.user.username, initialPassword: body.password ? undefined : password };
    } catch (error) {
      if (isUnique(error)) throw conflict('Username, email, atau NISN sudah digunakan.');
      throw error;
    }
  });

  app.patch('/api/students/:id', { preHandler: [requireAuth, requirePermission('user:update')] }, async (request) => {
    const ctx = ctxOf(request);
    const { id } = idParam.parse(request.params);
    const body = validate(studentUpdateSchema, request.body);
    const schoolId = resolveSchoolId(ctx, (request.query as { schoolId?: string }).schoolId);
    const existing = await db.query.students.findFirst({
      where: and(eq(students.id, id), eq(students.schoolId, schoolId)),
    });
    if (!existing) throw notFound('Siswa');
    const userUpdate: Record<string, unknown> = {};
    if (body.fullName) userUpdate.fullName = body.fullName;
    if (body.email !== undefined) userUpdate.email = body.email || `${existing.userId}@ais.local`;
    if (body.isActive !== undefined) userUpdate.isActive = body.isActive;
    const studentUpdate: Record<string, unknown> = {};
    if (body.nisn) studentUpdate.nisn = body.nisn;
    if (body.classId !== undefined) studentUpdate.classId = body.classId;
    if (body.enrollmentDate !== undefined) studentUpdate.enrollmentDate = body.enrollmentDate;
    if (body.status) studentUpdate.status = body.status;

    try {
      await db.transaction(async (tx) => {
        if (Object.keys(userUpdate).length) {
          await tx.update(users).set(userUpdate as never).where(eq(users.id, existing.userId));
        }
        if (Object.keys(studentUpdate).length) {
          await tx.update(students).set(studentUpdate as never).where(eq(students.id, id));
        }
      });
      await audit({ ctx, request, action: 'student:update', entity: 'student', entityId: id, before: existing, after: { ...studentUpdate, ...userUpdate } });
      return { success: true };
    } catch (error) {
      if (isUnique(error)) throw conflict('NISN atau email sudah digunakan.');
      throw error;
    }
  });

  app.delete('/api/students/:id', { preHandler: [requireAuth, requirePermission('user:delete')] }, async (request) => {
    const ctx = ctxOf(request);
    const { id } = idParam.parse(request.params);
    const schoolId = resolveSchoolId(ctx, (request.query as { schoolId?: string }).schoolId);
    const existing = await db.query.students.findFirst({
      where: and(eq(students.id, id), eq(students.schoolId, schoolId)),
    });
    if (!existing) throw notFound('Siswa');
    await db.transaction(async (tx) => {
      await tx.update(users).set({ deletedAt: new Date(), isActive: false }).where(eq(users.id, existing.userId));
      await tx.update(students).set({ status: 'inactive' }).where(eq(students.id, id));
    });
    await audit({ ctx, request, action: 'student:delete', entity: 'student', entityId: id, before: existing });
    return { success: true };
  });

  app.get('/api/teachers', { preHandler: [requireAuth, requirePermission('user:read')] }, async (request) => {
    const query = listQuery.parse(request.query);
    const ctx = ctxOf(request);
    const schoolId = resolveSchoolId(ctx, query.schoolId);
    const conditions = [eq(teachers.schoolId, schoolId), isNull(users.deletedAt)];
    if (query.search) {
      conditions.push(
        or(
          ilike(users.fullName, `%${query.search}%`),
          ilike(users.username, `%${query.search}%`),
          ilike(teachers.nip ?? users.username, `%${query.search}%`),
        )!,
      );
    }
    const where = and(...conditions);
    const rows = await db
      .select({
        id: teachers.id,
        schoolId: teachers.schoolId,
        userId: teachers.userId,
        nip: teachers.nip,
        specialization: teachers.specialization,
        status: teachers.status,
        username: users.username,
        fullName: users.fullName,
        email: users.email,
        isActive: users.isActive,
        createdAt: users.createdAt,
      })
      .from(teachers)
      .innerJoin(users, eq(teachers.userId, users.id))
      .where(where)
      .orderBy(desc(users.createdAt))
      .limit(query.perPage)
      .offset((query.page - 1) * query.perPage);
    const [count] = await db
      .select({ value: sql<number>`count(*)::int` })
      .from(teachers)
      .innerJoin(users, eq(teachers.userId, users.id))
      .where(where);
    return {
      items: rows,
      meta: {
        page: query.page,
        perPage: query.perPage,
        total: count?.value ?? 0,
        totalPages: Math.max(1, Math.ceil((count?.value ?? 0) / query.perPage)),
      },
    };
  });

  app.post('/api/teachers', { preHandler: [requireAuth, requirePermission('user:create')] }, async (request) => {
    const ctx = ctxOf(request);
    const body = validate(teacherCreateSchema, request.body);
    const schoolId = resolveSchoolId(ctx, (request.query as { schoolId?: string }).schoolId);
    const password = body.password || generatedPassword();
    const passwordHash = await hash(password, 12);
    const teacherRoleId = await roleId('teacher');
    try {
      const result = await db.transaction(async (tx) => {
        const [user] = await tx
          .insert(users)
          .values({
            username: body.username,
            email: body.email || `${body.username}@ais.local`,
            passwordHash,
            fullName: body.fullName,
            schoolId,
            mustChangePassword: !body.password,
          })
          .returning();
        const [teacher] = await tx
          .insert(teachers)
          .values({
            userId: user!.id,
            schoolId,
            nip: body.nip ?? null,
            specialization: body.specialization ?? null,
            status: body.status,
          })
          .returning();
        await tx.insert(userRoles).values({ userId: user!.id, roleId: teacherRoleId, schoolId });
        return { user: user!, teacher: teacher! };
      });
      await audit({ ctx, request, action: 'teacher:create', entity: 'teacher', entityId: result.teacher.id, after: result.teacher });
      return { ...result.teacher, username: result.user.username, initialPassword: body.password ? undefined : password };
    } catch (error) {
      if (isUnique(error)) throw conflict('Username atau email sudah digunakan.');
      throw error;
    }
  });

  app.patch('/api/teachers/:id', { preHandler: [requireAuth, requirePermission('user:update')] }, async (request) => {
    const ctx = ctxOf(request);
    const { id } = idParam.parse(request.params);
    const body = validate(teacherUpdateSchema, request.body);
    const schoolId = resolveSchoolId(ctx, (request.query as { schoolId?: string }).schoolId);
    const existing = await db.query.teachers.findFirst({
      where: and(eq(teachers.id, id), eq(teachers.schoolId, schoolId)),
    });
    if (!existing) throw notFound('Guru');
    const userUpdate: Record<string, unknown> = {};
    if (body.fullName) userUpdate.fullName = body.fullName;
    if (body.email !== undefined) userUpdate.email = body.email || `${existing.userId}@ais.local`;
    if (body.isActive !== undefined) userUpdate.isActive = body.isActive;
    const teacherUpdate: Record<string, unknown> = {};
    if (body.nip !== undefined) teacherUpdate.nip = body.nip;
    if (body.specialization !== undefined) teacherUpdate.specialization = body.specialization;
    if (body.status) teacherUpdate.status = body.status;
    await db.transaction(async (tx) => {
      if (Object.keys(userUpdate).length) await tx.update(users).set(userUpdate as never).where(eq(users.id, existing.userId));
      if (Object.keys(teacherUpdate).length) await tx.update(teachers).set(teacherUpdate as never).where(eq(teachers.id, id));
    });
    await audit({ ctx, request, action: 'teacher:update', entity: 'teacher', entityId: id, before: existing, after: teacherUpdate });
    return { success: true };
  });

  app.delete('/api/teachers/:id', { preHandler: [requireAuth, requirePermission('user:delete')] }, async (request) => {
    const ctx = ctxOf(request);
    const { id } = idParam.parse(request.params);
    const schoolId = resolveSchoolId(ctx, (request.query as { schoolId?: string }).schoolId);
    const existing = await db.query.teachers.findFirst({
      where: and(eq(teachers.id, id), eq(teachers.schoolId, schoolId)),
    });
    if (!existing) throw notFound('Guru');
    await db.transaction(async (tx) => {
      await tx.update(users).set({ deletedAt: new Date(), isActive: false }).where(eq(users.id, existing.userId));
      await tx.update(teachers).set({ status: 'inactive' }).where(eq(teachers.id, id));
    });
    await audit({ ctx, request, action: 'teacher:delete', entity: 'teacher', entityId: id, before: existing });
    return { success: true };
  });

  app.post('/api/users/:id/reset-password', { preHandler: [requireAuth, requirePermission('user:reset_password')] }, async (request) => {
    const ctx = ctxOf(request);
    const { id } = userIdParam.parse(request.params);
    const body = validate(resetPasswordSchema, request.body);
    const schoolId = resolveSchoolId(ctx, (request.query as { schoolId?: string }).schoolId);
    const user = await db.query.users.findFirst({
      where: and(eq(users.id, id), eq(users.schoolId, schoolId), isNull(users.deletedAt)),
    });
    if (!user) throw notFound('Pengguna');
    await db
      .update(users)
      .set({ passwordHash: await hash(body.newPassword, 12), mustChangePassword: true, failedLoginAttempts: 0, lockedUntil: null })
      .where(eq(users.id, id));
    await audit({ ctx, request, action: 'user.reset_password', entity: 'user', entityId: id });
    return { success: true };
  });

  app.post('/api/users/:id/toggle-active', { preHandler: [requireAuth, requirePermission('user:update')] }, async (request) => {
    const ctx = ctxOf(request);
    const { id } = userIdParam.parse(request.params);
    const schoolId = resolveSchoolId(ctx, (request.query as { schoolId?: string }).schoolId);
    const user = await db.query.users.findFirst({
      where: and(eq(users.id, id), eq(users.schoolId, schoolId), isNull(users.deletedAt)),
    });
    if (!user) throw notFound('Pengguna');
    await db.update(users).set({ isActive: !user.isActive }).where(eq(users.id, id));
    await audit({ ctx, request, action: 'user.toggle_active', entity: 'user', entityId: id, after: { isActive: !user.isActive } });
    return { isActive: !user.isActive };
  });
};
