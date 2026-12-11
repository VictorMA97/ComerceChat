// Aplica las migraciones del servicio analytics (esquema analytics, con su propia tabla de control) con su
// rol, que solo es dueño de ese esquema (MIGRACION §3.4).
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runServiceMigrations } from '@comercechat/service-kit/db';
import { loadEnv } from '../config/env.js';

await runServiceMigrations({
  service: 'analytics',
  url: loadEnv().ANALYTICS_DATABASE_URL,
  schema: 'analytics',
  migrationsFolder: join(dirname(fileURLToPath(import.meta.url)), '../../drizzle'),
});
