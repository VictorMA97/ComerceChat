import { defineConfig } from 'drizzle-kit';
import { loadEnv } from './src/config/env.js';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema.ts',
  out: './drizzle',
  dbCredentials: { url: loadEnv().ANALYTICS_DATABASE_URL },
  schemaFilter: ['analytics'],
  migrations: { schema: 'analytics' },
  strict: true,
  verbose: true,
});
