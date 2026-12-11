// Aplica las migraciones del servicio fake-pos (esquema fake_pos, con su propia tabla de control) con su
// rol, que solo es dueño de ese esquema (MIGRACION §3.4).
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrateSchema } from '@comercechat/service-kit/db';
import pg from 'pg';
import { loadEnv } from '../config/env.js';

const pool = new pg.Pool({ connectionString: loadEnv().FAKE_POS_DATABASE_URL });
try {
  const applied = await migrateSchema(pool, {
    migrationsFolder: join(dirname(fileURLToPath(import.meta.url)), '../../drizzle'),
    schema: 'fake_pos',
  });
  console.log(`Migraciones del servicio fake-pos aplicadas (${applied} nuevas).`);
} finally {
  await pool.end();
}
