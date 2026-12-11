import { defineConfig } from 'drizzle-kit';
import { loadEnv } from './src/config/env.js';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema/index.ts',
  out: './drizzle',
  dbCredentials: { url: loadEnv().LOYALTY_DATABASE_URL },
  schemaFilter: ['loyalty'],
  migrations: { schema: 'loyalty' },
  strict: true,
  verbose: true,
});
