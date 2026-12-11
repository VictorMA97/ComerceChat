import { readMigrationFiles } from 'drizzle-orm/migrator';
import pg from 'pg';

/**
 * Aplica las migraciones de un servicio con su propio rol (MIGRACION §3.4). Hace lo mismo que el
 * migrador de drizzle (`migrate`): la misma tabla de control `<esquema>.__drizzle_migrations`, el
 * mismo criterio (las migraciones posteriores a la última aplicada, por fecha) y todas en una
 * transacción. La diferencia es que no ejecuta `CREATE SCHEMA IF NOT EXISTS`: Postgres exige permiso
 * CREATE sobre la base de datos aunque el esquema exista, y el rol del servicio solo es dueño de su
 * esquema. El esquema lo crea `pnpm db:migrate` con el administrador (tools/db, roles.ts).
 */
export async function migrateSchema(
  pool: pg.Pool,
  { migrationsFolder, schema }: { migrationsFolder: string; schema: string },
): Promise<number> {
  const migrations = readMigrationFiles({ migrationsFolder });
  const table = `"${schema.replace(/"/g, '""')}"."__drizzle_migrations"`;
  const client = await pool.connect();
  try {
    await client.query(
      `CREATE TABLE IF NOT EXISTS ${table} (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint)`,
    );
    const { rows } = await client.query<{ created_at: string }>(
      `SELECT created_at FROM ${table} ORDER BY created_at DESC LIMIT 1`,
    );
    const last = rows[0] ? Number(rows[0].created_at) : undefined;
    const pending = migrations.filter((m) => last === undefined || last < m.folderMillis);
    await client.query('BEGIN');
    try {
      for (const m of pending) {
        for (const stmt of m.sql) await client.query(stmt);
        await client.query(`INSERT INTO ${table} (hash, created_at) VALUES ($1, $2)`, [
          m.hash,
          m.folderMillis,
        ]);
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    }
    return pending.length;
  } finally {
    client.release();
  }
}

/**
 * Script `db:migrate` de un servicio: abre un pool con su rol, aplica sus migraciones
 * (`migrateSchema`), dice cuántas eran nuevas y cierra el pool.
 */
export async function runServiceMigrations(opts: {
  service: string;
  url: string;
  schema: string;
  migrationsFolder: string;
}): Promise<void> {
  const pool = new pg.Pool({ connectionString: opts.url });
  try {
    const applied = await migrateSchema(pool, opts);
    console.log(`Migraciones del servicio ${opts.service} aplicadas (${applied} nuevas).`);
  } finally {
    await pool.end();
  }
}
