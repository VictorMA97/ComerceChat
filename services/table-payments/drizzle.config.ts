import { defineConfig } from 'drizzle-kit';
import { loadEnv } from './src/config/env.js';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema/index.ts',
  out: './drizzle',
  dbCredentials: { url: loadEnv().TABLE_PAYMENTS_DATABASE_URL },
  schemaFilter: ['payments'],
  migrations: { schema: 'payments' },
  strict: true,
  verbose: true,
});
