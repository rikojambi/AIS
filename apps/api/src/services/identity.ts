import { and, eq, isNull } from 'drizzle-orm';
import {
  permissions as permissionsTable,
  rolePermissions,
  roles as rolesTable,
  userRoles,
  users,
} from '@ais/schema';
import { db } from '../db/client.js';

export interface Identity {
  id: string;
  username: string;
  fullName: string;
  email: string;
  schoolId: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
  roles: string[];
  permissions: string[];
  isSuperAdmin: boolean;
}

export async function loadIdentity(userId: string): Promise<Identity | null> {
  const user = await db.query.users.findFirst({
    where: and(eq(users.id, userId), isNull(users.deletedAt)),
  });
  if (!user) return null;

  const roleRows = await db
    .select({ name: rolesTable.name })
    .from(userRoles)
    .innerJoin(rolesTable, eq(userRoles.roleId, rolesTable.id))
    .where(eq(userRoles.userId, user.id));
  const roles = roleRows.map((r) => r.name);

  let permissionCodes: string[] = [];
  if (!roles.includes('super_admin')) {
    const rows = await db
      .selectDistinct({ code: permissionsTable.code })
      .from(rolePermissions)
      .innerJoin(userRoles, eq(rolePermissions.roleId, userRoles.roleId))
      .innerJoin(permissionsTable, eq(rolePermissions.permissionId, permissionsTable.id))
      .where(eq(userRoles.userId, user.id));
    permissionCodes = rows.map((r) => r.code);
  }

  return {
    id: user.id,
    username: user.username,
    fullName: user.fullName,
    email: user.email,
    schoolId: user.schoolId,
    isActive: user.isActive,
    mustChangePassword: user.mustChangePassword,
    roles,
    permissions: roles.includes('super_admin') ? ['*'] : permissionCodes,
    isSuperAdmin: roles.includes('super_admin'),
  };
}
