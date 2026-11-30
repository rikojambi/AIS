import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './packages/schema/src/index.ts',
  out: './apps/api/drizzle',
  strict: true,
  verbose: true,
});
