import type { FastifyInstance } from 'fastify';
import {
  academicYears,
  classes,
  departments,
  schools,
  semesters,
  subjects,
} from '@ais/schema';
import { requireRole } from '../../middleware/rbac.js';
import { createCrudRoutes } from './crud.js';
import {
  academicYearCreateSchema,
  academicYearUpdateSchema,
  classCreateSchema,
  classUpdateSchema,
  departmentCreateSchema,
  departmentUpdateSchema,
  schoolCreateSchema,
  schoolUpdateSchema,
  semesterCreateSchema,
  semesterUpdateSchema,
  subjectCreateSchema,
  subjectUpdateSchema,
} from './schemas.js';

const masterPermissions = {
  read: 'master:read',
  create: 'master:create',
  update: 'master:update',
  delete: 'master:delete',
};

export async function registerMasterRoutes(app: FastifyInstance): Promise<void> {
  await app.register(
    createCrudRoutes({
      path: '/api/schools',
      table: schools as never,
      entity: 'school',
      schoolScoped: true,
      superAdminAllSchools: true,
      skipSchoolIdOnWrite: true,
      searchColumns: ['name', 'npsn', 'city'],
      createSchema: schoolCreateSchema,
      updateSchema: schoolUpdateSchema,
      permissions: {
        read: 'school:read',
        create: 'school:create',
        update: 'school:update',
        delete: 'school:delete',
      },
      extraPreHandler: {
        list: [],
        create: [requireRole('super_admin')],
        update: [requireRole('super_admin')],
        delete: [requireRole('super_admin')],
      },
    }),
  );

  await app.register(
    createCrudRoutes({
      path: '/api/academic-years',
      table: academicYears as never,
      entity: 'academic_year',
      schoolScoped: true,
      searchColumns: ['name'],
      createSchema: academicYearCreateSchema,
      updateSchema: academicYearUpdateSchema,
      permissions: masterPermissions,
    }),
  );

  await app.register(
    createCrudRoutes({
      path: '/api/semesters',
      table: semesters as never,
      entity: 'semester',
      schoolScoped: true,
      searchColumns: ['name'],
      createSchema: semesterCreateSchema,
      updateSchema: semesterUpdateSchema,
      permissions: masterPermissions,
      beforeCreate: async (data) => {
        if (data.isActive) {
          // Diproses lebih lanjut oleh service asesmen; di sini cukup tandai aktif.
          data.isActive = true;
        }
        return data;
      },
    }),
  );

  await app.register(
    createCrudRoutes({
      path: '/api/departments',
      table: departments as never,
      entity: 'department',
      schoolScoped: true,
      searchColumns: ['code', 'name'],
      createSchema: departmentCreateSchema,
      updateSchema: departmentUpdateSchema,
      permissions: masterPermissions,
    }),
  );

  await app.register(
    createCrudRoutes({
      path: '/api/subjects',
      table: subjects as never,
      entity: 'subject',
      schoolScoped: true,
      searchColumns: ['code', 'name'],
      createSchema: subjectCreateSchema,
      updateSchema: subjectUpdateSchema,
      permissions: masterPermissions,
    }),
  );

  await app.register(
    createCrudRoutes({
      path: '/api/classes',
      table: classes as never,
      entity: 'class',
      schoolScoped: true,
      searchColumns: ['name', 'room'],
      createSchema: classCreateSchema,
      updateSchema: classUpdateSchema,
      permissions: masterPermissions,
    }),
  );
}
