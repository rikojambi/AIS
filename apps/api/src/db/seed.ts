import { hash } from 'bcryptjs';
import { and, eq } from 'drizzle-orm';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  curricula,
  phases,
  permissions as permissionsTable,
  rolePermissions,
  roles as rolesTable,
  userRoles,
  users,
} from '@ais/schema';
import { db } from './client.js';
import { runMigrations } from './migrator.js';
import { PERMISSION_DEFINITIONS, ROLE_PERMISSION_MAP } from '../permissions.js';

const ROLE_NAMES = ['super_admin', 'school_admin', 'teacher', 'student', 'invigilator'] as const;

const PHASES = [
  { code: 'F', name: 'Fondasi', orderIndex: 1 },
  { code: 'A', name: 'Awal', orderIndex: 2 },
  { code: 'D', name: 'Dasar', orderIndex: 3 },
  { code: 'L', name: 'Lanjut', orderIndex: 4 },
  { code: 'M', name: 'Menengah', orderIndex: 5 },
  { code: 'P', name: 'Akhir', orderIndex: 6 },
] as const;

export async function seedDatabase(): Promise<void> {
  const applied = await runMigrations();
  if (applied.length) {
    console.log(`[AIS] Migrasi diterapkan: ${applied.join(', ')}`);
  }

  for (const name of ROLE_NAMES) {
    await db
      .insert(rolesTable)
      .values({ name, description: `${name} role`, isSystem: true })
      .onConflictDoNothing({ target: rolesTable.name });
  }

  await db.insert(permissionsTable).values([...PERMISSION_DEFINITIONS]).onConflictDoNothing({
    target: permissionsTable.code,
  });

  const allPermissions = await db.select().from(permissionsTable);
  const allRoles = await db.select().from(rolesTable);
  const permissionByCode = new Map(allPermissions.map((p) => [p.code, p.id]));

  const desiredByRole = new Map<string, Set<string>>();
  for (const role of allRoles) {
    const codes = ROLE_PERMISSION_MAP[role.name] ?? [];
    desiredByRole.set(role.id, new Set(codes));
    const rows = codes
      .map((code) => permissionByCode.get(code))
      .filter((id): id is string => Boolean(id))
      .map((permissionId) => ({ roleId: role.id, permissionId }));
    if (rows.length) {
      await db.insert(rolePermissions).values(rows).onConflictDoNothing();
    }
  }

  // Peran sistem selalu mengikuti peta izin terbaru, termasuk pada database lama.
  const grants = await db
    .select({ roleId: rolePermissions.roleId, permissionId: rolePermissions.permissionId, code: permissionsTable.code })
    .from(rolePermissions)
    .innerJoin(permissionsTable, eq(rolePermissions.permissionId, permissionsTable.id));
  for (const grant of grants) {
    if (desiredByRole.get(grant.roleId)?.has(grant.code)) continue;
    await db
      .delete(rolePermissions)
      .where(
        and(eq(rolePermissions.roleId, grant.roleId), eq(rolePermissions.permissionId, grant.permissionId)),
      );
  }

  let curriculum = await db.query.curricula.findFirst({
    where: eq(curricula.code, 'merdeka'),
  });
  if (!curriculum) {
    const [created] = await db
      .insert(curricula)
      .values({
        schoolId: null,
        code: 'merdeka',
        name: 'Kurikulum Merdeka',
        description: 'Kerangka kurikulum nasional Merdeka Belajar',
        isActive: true,
      })
      .returning();
    curriculum = created!;
  }

  for (const phase of PHASES) {
    await db
      .insert(phases)
      .values({
        curriculumId: curriculum.id,
        code: phase.code,
        name: phase.name,
        description: `Fase ${phase.name}`,
        orderIndex: phase.orderIndex,
      })
      .onConflictDoNothing({ target: [phases.curriculumId, phases.code] });
  }

  const existingAdmin = await db.query.users.findFirst({
    where: eq(users.username, 'superadmin'),
  });
  if (!existingAdmin) {
    const passwordHash = await hash('SuperAdmin123!', 12);
    const [admin] = await db
      .insert(users)
      .values({
        username: 'superadmin',
        email: 'superadmin@ais.local',
        passwordHash,
        fullName: 'Super Administrator',
        schoolId: null,
        isActive: true,
        mustChangePassword: true,
      })
      .returning();

    const superRole = allRoles.find((r) => r.name === 'super_admin');
    if (admin && superRole) {
      await db
        .insert(userRoles)
        .values({ userId: admin.id, roleId: superRole.id, schoolId: null })
        .onConflictDoNothing();
    }
    console.log('[AIS] Akun superadmin dibuat: superadmin / SuperAdmin123! (wajib diganti)');
  }

  console.log(`[AIS] Seed selesai. ${allPermissions.length} permission, ${allRoles.length} role aktif.`);
}

const isDirectRun = process.argv[1]
  ? fileURLToPath(import.meta.url) === resolve(process.argv[1])
  : false;

if (isDirectRun) {
  seedDatabase()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error('[AIS] Seed gagal:', error);
      process.exit(1);
    });
}
