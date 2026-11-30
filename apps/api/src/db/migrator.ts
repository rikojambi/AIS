import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { raw } from './client.js';

const here = dirname(fileURLToPath(import.meta.url));
export const migrationsDir = resolve(here, '../../drizzle');

export async function runMigrations(): Promise<string[]> {
  await raw.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id serial PRIMARY KEY,
      filename varchar(255) NOT NULL UNIQUE,
      applied_at timestamptz NOT NULL DEFAULT now()
    );
  `);

  const existing =
    (await raw.exec(`SELECT filename FROM schema_migrations ORDER BY id;`)) as Array<{
      rows: Array<{ filename: string }>;
    }>;
  const applied = new Set(existing[0]?.rows.map((r) => r.filename) ?? []);

  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const newlyApplied: string[] = [];
  for (const filename of files) {
    if (applied.has(filename)) continue;
    const sql = readFileSync(join(migrationsDir, filename), 'utf8');
    await raw.exec(`BEGIN;\n${sql}\nCOMMIT;`);
    await raw.exec(
      `INSERT INTO schema_migrations (filename) VALUES ('${filename.replace(/'/g, "''")}');`,
    );
    newlyApplied.push(filename);
  }
  return newlyApplied;
}
