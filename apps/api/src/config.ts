import { config as loadEnv } from 'dotenv';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const rootEnv = resolve(here, '../../..', '.env');
const localEnv = resolve(process.cwd(), '.env');

loadEnv({ path: rootEnv });
loadEnv({ path: localEnv });

const mode = (process.env.MODE ?? 'local').toLowerCase() === 'online' ? 'online' : 'local';
const nodeEnv = (process.env.NODE_ENV ?? 'production').toLowerCase();
const isProduction = nodeEnv === 'production';
const isTest = nodeEnv === 'test';

const jwtSecret = process.env.JWT_SECRET ?? 'ais-dev-access-secret-change-me';
const jwtRefreshSecret = process.env.JWT_REFRESH_SECRET ?? 'ais-dev-refresh-secret-change-me';

if (isProduction && (jwtSecret.startsWith('ais-dev-') || jwtRefreshSecret.startsWith('ais-dev-'))) {
  console.warn('[AIS] JWT_SECRET/JWT_REFRESH_SECRET masih menggunakan nilai bawaan. Ganti sebelum produksi!');
}

export const env = {
  mode: mode as 'local' | 'online',
  isProduction,
  isTest,
  port: Number(process.env.PORT ?? 3000),
  host: process.env.HOST ?? '0.0.0.0',
  databaseUrl: process.env.DATABASE_URL ?? '',
  dataDir: resolve(process.cwd(), process.env.DATA_DIR ?? './.data'),
  jwtSecret,
  jwtRefreshSecret,
  webOrigin: process.env.WEB_ORIGIN ?? 'http://localhost:5173',
  loginRateLimit: 10,
} as const;
