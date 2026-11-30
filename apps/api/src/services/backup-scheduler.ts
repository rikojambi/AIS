import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { and, inArray, lt, ne } from 'drizzle-orm';
import { backups } from '@ais/schema';
import { env } from '../config.js';
import { db } from '../db/client.js';
import { audit } from './audit.js';
import { backupDir, createBackup } from './backup.js';

export interface BackupSchedule {
  enabled: boolean;
  intervalHours: number;
  retentionDays: number;
  lastRunAt: string | null;
  nextRunAt: string | null;
}

export const DEFAULT_SCHEDULE: BackupSchedule = {
  enabled: false,
  intervalHours: 24,
  retentionDays: 30,
  lastRunAt: null,
  nextRunAt: null,
};

const schedulePath = join(env.dataDir, 'backup-schedule.json');
let timer: ReturnType<typeof setTimeout> | null = null;

function nextAt(from: Date, hours: number): string {
  return new Date(from.getTime() + hours * 3_600_000).toISOString();
}

export function readSchedule(): BackupSchedule {
  try {
    if (!existsSync(schedulePath)) return { ...DEFAULT_SCHEDULE };
    const parsed = JSON.parse(readFileSync(schedulePath, 'utf8')) as Partial<BackupSchedule>;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : DEFAULT_SCHEDULE.enabled,
      intervalHours:
        typeof parsed.intervalHours === 'number' && parsed.intervalHours >= 1 && parsed.intervalHours <= 168
          ? parsed.intervalHours
          : DEFAULT_SCHEDULE.intervalHours,
      retentionDays:
        typeof parsed.retentionDays === 'number' && parsed.retentionDays >= 0 && parsed.retentionDays <= 365
          ? parsed.retentionDays
          : DEFAULT_SCHEDULE.retentionDays,
      lastRunAt: typeof parsed.lastRunAt === 'string' ? parsed.lastRunAt : null,
      nextRunAt: typeof parsed.nextRunAt === 'string' ? parsed.nextRunAt : null,
    };
  } catch {
    return { ...DEFAULT_SCHEDULE };
  }
}

export function writeSchedule(value: BackupSchedule): BackupSchedule {
  mkdirSync(env.dataDir, { recursive: true });
  writeFileSync(schedulePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  return value;
}

async function pruneBackups(retentionDays: number, keepId: string): Promise<number> {
  if (retentionDays <= 0) return 0;
  const cutoff = new Date(Date.now() - retentionDays * 3_600_000 * 24);
  const old = await db
    .select({ id: backups.id, filename: backups.filename })
    .from(backups)
    .where(and(lt(backups.createdAt, cutoff), ne(backups.id, keepId)));
  if (!old.length) return 0;
  for (const row of old) {
    try {
      const path = join(backupDir, row.filename);
      if (existsSync(path)) unlinkSync(path);
    } catch (error) {
      console.warn(`[AIS] Gagal menghapus berkas backup lama ${row.filename}:`, error);
    }
  }
  await db.delete(backups).where(inArray(backups.id, old.map((row) => row.id)));
  return old.length;
}

export async function runScheduledBackup(actorId: string | null = null) {
  const schedule = readSchedule();
  const note = `backup otomatis (${schedule.intervalHours} jam)`;
  const record = await createBackup(actorId, note);
  const pruned = await pruneBackups(schedule.retentionDays, record.id);
  const completedAt = new Date();
  writeSchedule({
    ...schedule,
    lastRunAt: completedAt.toISOString(),
    nextRunAt: nextAt(completedAt, schedule.intervalHours),
  });
  await audit({
    actorId,
    action: 'system.backup_auto',
    entity: 'backup',
    entityId: record.id,
    after: { filename: record.filename, pruned, automatic: actorId === null },
  });
  return { ...record, pruned };
}

export function updateSchedule(patch: Pick<BackupSchedule, 'enabled' | 'intervalHours' | 'retentionDays'>): BackupSchedule {
  const current = readSchedule();
  const updated = writeSchedule({
    ...current,
    ...patch,
    nextRunAt: patch.enabled ? current.nextRunAt ?? nextAt(new Date(), patch.intervalHours) : null,
  });
  startBackupScheduler();
  return updated;
}

export function stopBackupScheduler(): void {
  if (!timer) return;
  clearTimeout(timer);
  timer = null;
}

export function startBackupScheduler(): void {
  stopBackupScheduler();
  const schedule = readSchedule();
  if (!schedule.enabled) return;

  const planned = schedule.nextRunAt ? new Date(schedule.nextRunAt).getTime() : Date.now();
  const delay = Number.isFinite(planned) && planned > Date.now() ? planned - Date.now() : 1000;
  timer = setTimeout(() => {
    void (async () => {
      try {
        await runScheduledBackup(null);
      } catch (error) {
        console.error('[AIS] Backup otomatis gagal:', error);
        const current = readSchedule();
        writeSchedule({ ...current, nextRunAt: nextAt(new Date(), current.intervalHours) });
      } finally {
        startBackupScheduler();
      }
    })();
  }, delay);
}
