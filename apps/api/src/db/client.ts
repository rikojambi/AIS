import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { drizzle as drizzleNode, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from '@ais/schema';
import { env } from '../config.js';

/**
 * Satu tipe database untuk seluruh service. Runtime dapat berupa PGlite (LAN)
 * maupun node-postgres (online); keduanya memakai dialek SQL dan skema yang sama.
 */
export type Database = NodePgDatabase<typeof schema>;

type RawResult = { rows: Array<Record<string, unknown>> };

type RawClient = {
  exec: (sql: string) => Promise<RawResult[]>;
  end: () => Promise<void>;
};

let db: Database;
let raw: RawClient;
let clientLabel = 'pglite';

if (env.mode === 'online') {
  if (!env.databaseUrl) {
    throw new Error('MODE=online memerlukan DATABASE_URL di environment variable.');
  }
  const pool = new Pool({ connectionString: env.databaseUrl, max: 20 });
  db = drizzleNode(pool, { schema }) as unknown as Database;
  raw = {
    exec: async (sql) => {
      const result = await pool.query(sql);
      return [result];
    },
    end: async () => pool.end(),
  };
  clientLabel = 'postgresql';
} else {
  const dataDir = join(env.dataDir, 'pglite');
  mkdirSync(dirname(dataDir), { recursive: true });
  const pglite = new PGlite({ dataDir, relaxedDurability: false });
  await pglite.waitReady;
  db = drizzlePglite(pglite, { schema }) as unknown as Database;
  raw = {
    exec: async (sql) => pglite.exec(sql),
    end: async () => pglite.close(),
  };
  clientLabel = `pglite:${dataDir}`;
}

export { db, raw, clientLabel };

export async function closeDatabase(): Promise<void> {
  await raw.end();
}
