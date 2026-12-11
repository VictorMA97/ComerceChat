// Aplica las migraciones del servicio table-payments (esquema payments, con su propia tabla de control).
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { loadEnv } from '../config/env.js';

const pool = new pg.Pool({ connectionString: loadEnv().DATABASE_URL });
try {
  // Hasta MS F6 las migraciones eran de apps/api, con su tabla de control en `drizzle`. La línea base
  // nueva no puede aplicarse sobre esas tablas: la base de datos local se rehace una vez.
  const { rows } = await pool.query<{ legacy: boolean }>(
    `select to_regclass('drizzle.__drizzle_migrations') is not null as legacy`,
  );
  if (rows[0]?.legacy) {
    throw new Error(
      'La base de datos local es anterior a MS F6 (migraciones de apps/api). Ejecuta `pnpm db:reset` una vez: la borra, migra y carga el seed.',
    );
  }
  await migrate(drizzle(pool), {
    migrationsFolder: join(dirname(fileURLToPath(import.meta.url)), '../../drizzle'),
    migrationsSchema: 'payments',
  });
  console.log('Migraciones del servicio table-payments aplicadas.');
} finally {
  await pool.end();
}
