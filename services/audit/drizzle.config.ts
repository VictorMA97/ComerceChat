import { defineConfig } from 'drizzle-kit';
import { loadEnv } from './src/config/env.js';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema.ts',
  out: './drizzle',
  dbCredentials: { url: loadEnv().AUDIT_DATABASE_URL },
  schemaFilter: ['audit'],
  migrations: { schema: 'audit' },
  strict: true,
  verbose: true,
});
