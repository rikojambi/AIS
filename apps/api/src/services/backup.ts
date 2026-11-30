import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { eq, getTableColumns, getTableName, isTable } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import * as schema from '@ais/schema';
import { env } from '../config.js';
import { db, raw } from '../db/client.js';
import { AppError } from '../errors.js';

const SKIP_TABLES = new Set(['schema_migrations', 'audit_logs']);

const RESTORE_ORDER = [
  'schools',
  'roles',
  'permissions',
  'curricula',
  'departments',
  'subjects',
  'phases',
  'elements',
  'academic_years',
  'semesters',
  'users',
  'user_roles',
  'backups',
  'role_permissions',
  'refresh_tokens',
  'teachers',
  'classes',
  'students',
  'class_members',
  'teacher_subjects',
  'materials',
  'learning_outcomes',
  'learning_objectives',
  'tp_materials',
  'question_indicators',
  'question_banks',
  'questions',
  'question_options',
  'question_pairs',
  'question_media',
  'question_revisions',
  'assessments',
  'assessment_blueprints',
  'assessment_questions',
  'assessment_participants',
  'exam_sessions',
  'student_answers',
  'answer_events',
  'exam_events',
  'exam_warnings',
  'scoring_rubrics',
  'manual_scores',
  'assessment_results',
  'item_analyses',
  'reliability_analyses',
  'student_progress',
  'notifications',
];

const allTables = Object.values(schema).filter((value) => isTable(value)) as unknown as PgTable[];
const tableByName = new Map(allTables.map((table) => [getTableName(table), table]));

/** JSON menyimpan Date sebagai string; kembalikan ke Date sebelum ditulis ke kolom timestamp/date. */
function reviveDateColumns(table: PgTable, row: Record<string, unknown>): Record<string, unknown> {
  const columns = getTableColumns(table) as Record<string, { dataType?: string }>;
  const revived = { ...row };
  for (const [key, column] of Object.entries(columns)) {
    if (column.dataType !== 'date') continue;
    const value = revived[key];
    if (typeof value === 'string' || typeof value === 'number') {
      const date = new Date(value);
      if (!Number.isNaN(date.getTime())) revived[key] = date;
    }
  }
  return revived;
}

export const backupDir = join(env.dataDir, 'backups');

export async function createBackup(createdBy: string | null, note?: string) {
  const tables: Record<string, unknown[]> = {};
  for (const [name, table] of tableByName) {
    if (SKIP_TABLES.has(name)) continue;
    tables[name] = await db.select().from(table);
  }
  const payload = {
    format: 'ais-backup-v1',
    createdAt: new Date().toISOString(),
    database: env.mode,
    tables,
  };
  const content = JSON.stringify(payload, null, 2);
  const checksum = createHash('sha256').update(content).digest('hex');
  const filename = `ais-backup-${Date.now()}.json`;
  const { mkdirSync } = await import('node:fs');
  mkdirSync(backupDir, { recursive: true });
  writeFileSync(join(backupDir, filename), content, 'utf8');

  const [record] = await db
    .insert(schema.backups)
    .values({
      filename,
      kind: 'full',
      sizeBytes: Buffer.byteLength(content, 'utf8'),
      checksum,
      createdBy,
      note: note ?? null,
    })
    .returning();
  return record!;
}

export async function restoreBackup(backupId: string, restoredBy: string | null) {
  const record = await db.query.backups.findFirst({
    where: eq(schema.backups.id, backupId),
  });
  if (!record) throw new AppError(404, 'NOT_FOUND', 'Backup tidak ditemukan.');

  const content = readFileSync(join(backupDir, record.filename), 'utf8');
  const checksum = createHash('sha256').update(content).digest('hex');
  if (checksum !== record.checksum) {
    throw new AppError(400, 'CHECKSUM_MISMATCH', 'File backup berubah/rusak.');
  }
  const payload = JSON.parse(content) as { format: string; tables: Record<string, unknown[]> };
  if (payload.format !== 'ais-backup-v1') {
    throw new AppError(400, 'INVALID_BACKUP', 'Format backup tidak dikenal.');
  }

  const tableNames = [...tableByName.keys()].filter((name) => !SKIP_TABLES.has(name));
  const truncateList = tableNames.map((name) => `"${name}"`).join(', ');
  await raw.exec(`TRUNCATE TABLE ${truncateList} RESTART IDENTITY CASCADE;`);

  for (const name of RESTORE_ORDER) {
    const rows = payload.tables[name];
    const table = tableByName.get(name);
    if (!rows?.length || !table) continue;
    for (let i = 0; i < rows.length; i += 500) {
      const chunk = rows
        .slice(i, i + 500)
        .map((row) => reviveDateColumns(table, row as Record<string, unknown>));
      await db.insert(table).values(chunk as never);
    }
  }

  // TRUNCATE ... CASCADE menghilangkan baris backup yang mereferensikan users.
  // Kembalikan riwayat dari payload, lalu daftar kembali backup yang sedang dipulihkan.
  await db
    .insert(schema.backups)
    .values({
      ...record,
      restoredAt: new Date(),
      note: `${record.note ?? ''} [restored]`.trim(),
    })
    .onConflictDoNothing({ target: schema.backups.id });

  // Pemulihan dapat mengganti baris users, sehingga ID actor sesi saat ini
  // mungkin tidak lagi ada. Simpan audit tanpa actor bila demikian.
  const [actor] = restoredBy
    ? await db
        .select({ id: schema.users.id })
        .from(schema.users)
        .where(eq(schema.users.id, restoredBy))
        .limit(1)
    : [];
  await db.insert(schema.auditLogs).values({
    actorId: actor?.id ?? null,
    action: 'system.restore',
    entity: 'backup',
    entityId: backupId,
    after: { filename: record.filename },
  });

  return { success: true, filename: record.filename };
}
