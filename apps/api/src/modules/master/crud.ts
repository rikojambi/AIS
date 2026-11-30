import { and, desc, eq, ilike, isNull, or, sql, type SQL } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { FastifyPluginAsync, FastifyRequest, preHandlerHookHandler } from 'fastify';
import type { ZodType } from 'zod';
import { z } from 'zod';
import { db } from '../../db/client.js';
import { conflict, hasDatabaseCode, notFound, validate } from '../../errors.js';
import { requireAuth, requirePermission } from '../../middleware/rbac.js';
import { audit } from '../../services/audit.js';
import { resolveSchoolId } from '../../services/scope.js';
import { ctxOf } from '../../types.js';

const idParam = z.object({ id: z.string().uuid() });

const listQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce.number().int().min(1).max(200).default(20),
  search: z.string().max(120).optional(),
  isActive: z.enum(['true', 'false']).optional(),
  schoolId: z.string().uuid().optional(),
});

export interface CrudOptions {
  path: string;
  table: PgTable & Record<string, PgColumn>;
  entity: string;
  schoolScoped: boolean;
  superAdminAllSchools?: boolean;
  includeGlobal?: boolean;
  skipSchoolIdOnWrite?: boolean;
  searchColumns?: string[];
  createSchema: ZodType;
  updateSchema: ZodType;
  permissions: {
    read: string;
    create: string;
    update: string;
    delete: string;
  };
  extraPreHandler?: Partial<Record<'list' | 'create' | 'update' | 'delete', preHandlerHookHandler[]>>;
  beforeCreate?: (data: Record<string, unknown>, request: FastifyRequest) => Promise<Record<string, unknown>>;
  beforeUpdate?: (data: Record<string, unknown>, request: FastifyRequest) => Promise<Record<string, unknown>>;
}

function isUniqueError(error: unknown): boolean {
  return hasDatabaseCode(error, '23505');
}

function isForeignKeyError(error: unknown): boolean {
  return hasDatabaseCode(error, '23503');
}

export function createCrudRoutes(options: CrudOptions): FastifyPluginAsync {
  return async (app) => {
    const table = options.table;
    const scopeCondition = (request: FastifyRequest): SQL | undefined => {
      if (!options.schoolScoped) return undefined;
      const ctx = ctxOf(request);
      const query = listQuery.safeParse(request.query);
      const requested = query.success ? query.data.schoolId : undefined;
      if (ctx.isSuperAdmin && !requested && options.superAdminAllSchools) return undefined;
      const schoolId = resolveSchoolId(ctx, requested);
      // Tabel sekolah tidak memiliki kolom school_id; scope memakai id sekolah itu sendiri.
      const column = 'schoolId' in table ? table.schoolId! : table.id;
      const own = eq(column, schoolId);
      return options.includeGlobal && 'schoolId' in table ? or(own, isNull(table.schoolId!))! : own;
    };

    const findScoped = async (id: string, request: FastifyRequest) => {
      const conditions: SQL[] = [];
      const scoped = scopeCondition(request);
      if (scoped) conditions.push(scoped);
      conditions.push(eq(table.id, id));
      if ('deletedAt' in table) conditions.push(isNull(table.deletedAt!));
      const rows = await db
        .select()
        .from(table)
        .where(and(...conditions))
        .limit(1);
      return rows[0];
    };

    app.get(options.path, { preHandler: [requireAuth, requirePermission(options.permissions.read), ...(options.extraPreHandler?.list ?? [])] }, async (request) => {
      const query = listQuery.parse(request.query);
      const conditions: SQL[] = [];
      const scoped = scopeCondition(request);
      if (scoped) conditions.push(scoped);
      if ('deletedAt' in table) conditions.push(isNull(table.deletedAt!));
      if (query.isActive && 'isActive' in table) {
        conditions.push(eq(table.isActive!, query.isActive === 'true'));
      }
      if (query.search && options.searchColumns?.length) {
        const searchConditions = options.searchColumns
          .filter((column) => column in table)
          .map((column) => ilike(table[column]!, `%${query.search}%`));
        if (searchConditions.length) conditions.push(or(...searchConditions)!);
      }
      const where = conditions.length ? and(...conditions) : undefined;
      const orderColumn = 'createdAt' in table ? table.createdAt! : table.id;
      const rows = await db
        .select()
        .from(table)
        .where(where)
        .orderBy(desc(orderColumn))
        .limit(query.perPage)
        .offset((query.page - 1) * query.perPage);
      const [countRow] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(table)
        .where(where);
      return {
        items: rows,
        meta: {
          page: query.page,
          perPage: query.perPage,
          total: countRow?.count ?? 0,
          totalPages: Math.max(1, Math.ceil((countRow?.count ?? 0) / query.perPage)),
        },
      };
    });

    app.get(
      `${options.path}/:id`,
      { preHandler: [requireAuth, requirePermission(options.permissions.read), ...(options.extraPreHandler?.list ?? [])] },
      async (request) => {
        const { id } = idParam.parse(request.params);
        const row = await findScoped(id, request);
        if (!row) throw notFound(options.entity);
        return row;
      },
    );

    app.post(
      options.path,
      { preHandler: [requireAuth, requirePermission(options.permissions.create), ...(options.extraPreHandler?.create ?? [])] },
      async (request) => {
        const ctx = ctxOf(request);
        let data = validate(options.createSchema, request.body) as Record<string, unknown>;
        if (options.beforeCreate) data = await options.beforeCreate(data, request);
        if (options.schoolScoped && !options.skipSchoolIdOnWrite) {
          const requestedSchoolId =
            (request.query as { schoolId?: string }).schoolId ?? (data.schoolId as string | undefined);
          data.schoolId = resolveSchoolId(ctx, requestedSchoolId);
        }
        try {
          const [row] = await db.insert(table).values(data as never).returning();
          await audit({
            ctx,
            request,
            action: `${options.entity}:create`,
            entity: options.entity,
            entityId: row?.id as string | undefined,
            after: row,
          });
          return row;
        } catch (error) {
          if (isUniqueError(error)) throw conflict('Data dengan kode/nama tersebut sudah ada.');
          if (isForeignKeyError(error)) throw conflict('Data referensi terkait tidak ditemukan.');
          throw error;
        }
      },
    );

    app.patch(
      `${options.path}/:id`,
      { preHandler: [requireAuth, requirePermission(options.permissions.update), ...(options.extraPreHandler?.update ?? [])] },
      async (request) => {
        const ctx = ctxOf(request);
        const { id } = idParam.parse(request.params);
        const existing = await findScoped(id, request);
        if (!existing) throw notFound(options.entity);
        let data = validate(options.updateSchema, request.body) as Record<string, unknown>;
        if (options.beforeUpdate) data = await options.beforeUpdate(data, request);
        delete data.schoolId;
        try {
          const [row] = await db
            .update(table)
            .set(data as never)
            .where(eq(table.id, id))
            .returning();
          await audit({
            ctx,
            request,
            action: `${options.entity}:update`,
            entity: options.entity,
            entityId: id,
            before: existing,
            after: row,
          });
          return row;
        } catch (error) {
          if (isUniqueError(error)) throw conflict('Data dengan kode/nama tersebut sudah ada.');
          if (isForeignKeyError(error)) throw conflict('Data referensi terkait tidak ditemukan.');
          throw error;
        }
      },
    );

    app.delete(
      `${options.path}/:id`,
      { preHandler: [requireAuth, requirePermission(options.permissions.delete), ...(options.extraPreHandler?.delete ?? [])] },
      async (request) => {
        const ctx = ctxOf(request);
        const { id } = idParam.parse(request.params);
        const existing = await findScoped(id, request);
        if (!existing) throw notFound(options.entity);
        try {
          if ('deletedAt' in table) {
            await db
              .update(table)
              .set({ deletedAt: new Date() } as never)
              .where(eq(table.id, id));
          } else {
            await db.delete(table).where(eq(table.id, id));
          }
          await audit({
            ctx,
            request,
            action: `${options.entity}:delete`,
            entity: options.entity,
            entityId: id,
            before: existing,
          });
          return { success: true };
        } catch (error) {
          if (isForeignKeyError(error)) {
            throw conflict('Data masih digunakan dan tidak dapat dihapus.');
          }
          throw error;
        }
      },
    );
  };
}
