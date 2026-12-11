import { defineConfig } from 'drizzle-kit';
import { loadEnv } from './src/config/env.js';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema.ts',
  out: './drizzle',
  dbCredentials: { url: loadEnv().FAKE_POS_DATABASE_URL },
  migrations: { schema: 'fake_pos' },
  strict: true,
  verbose: true,
});
