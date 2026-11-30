import { count } from 'drizzle-orm';
import { users } from '@ais/schema';
import { buildApp } from './app.js';
import { env } from './config.js';
import { db, closeDatabase, clientLabel } from './db/client.js';
import { runMigrations } from './db/migrator.js';
import { seedDatabase } from './db/seed.js';
import { startBackupScheduler } from './services/backup-scheduler.js';
import { attachWebSocket } from './realtime/ws.js';

async function main(): Promise<void> {
  const applied = await runMigrations();
  if (applied.length) console.log(`[AIS] Migrasi baru: ${applied.join(', ')}`);

  const [row] = await db.select({ value: count() }).from(users);
  if (!row || row.value === 0) {
    console.log('[AIS] Database kosong, menjalankan seed awal...');
    await seedDatabase();
  }

  const app = await buildApp();
  await app.listen({ port: env.port, host: env.host });
  attachWebSocket(app.server);
  startBackupScheduler();
  console.log(`[AIS] API siap: http://${env.host}:${env.port} (${clientLabel})`);

  const shutdown = async (signal: string) => {
    console.log(`[AIS] Menutup karena ${signal}...`);
    await app.close();
    await closeDatabase();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((error) => {
  console.error('[AIS] Gagal memulai API:', error);
  process.exit(1);
});
