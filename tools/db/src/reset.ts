// Borra la base de datos local entera: los esquemas de todos los servicios, `public` y los historiales
// de migraciones. Hace falta una vez en las bases anteriores a una nueva línea base (F1.6 y MS F6,
// ADR-029). Uso: pnpm db:reset (migra y carga el seed después).
import pg from 'pg';
import { loadPaymentsEnv } from '@comercechat/table-payments';
import { adminDatabaseUrl } from './admin-url.js';

const env = loadPaymentsEnv();
if (env.NODE_ENV === 'production') {
  throw new Error('db:reset borra todos los datos: no se puede ejecutar con NODE_ENV=production');
}
const SCHEMAS = [
  // Anteriores a MS F6: control de migraciones de apps/api y outbox e Idempotency-Key comunes.
  'drizzle',
  'platform',
  'identity',
  'venues',
  'payments',
  'loyalty',
  'audit',
  'analytics',
  'fake_pos',
  'fake_psp',
];
const pool = new pg.Pool({ connectionString: adminDatabaseUrl() });
try {
  await pool.query(`DROP SCHEMA IF EXISTS ${SCHEMAS.join(', ')} CASCADE`);
  // Las tablas de la PoC anterior a F1.6 y PostGIS estaban en `public`.
  await pool.query('DROP SCHEMA IF EXISTS public CASCADE');
  await pool.query('CREATE SCHEMA public');
  console.log('Base de datos local vacía.');
} finally {
  await pool.end();
}
