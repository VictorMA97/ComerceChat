import { defineConfig } from 'drizzle-kit';
import { loadEnv } from './src/config/env.js';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema/index.ts',
  out: './drizzle',
  dbCredentials: { url: loadEnv().IDENTITY_DATABASE_URL },
  schemaFilter: ['identity'],
  migrations: { schema: 'identity' },
  strict: true,
  verbose: true,
});
