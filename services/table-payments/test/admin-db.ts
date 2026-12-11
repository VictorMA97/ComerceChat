// Conexión del administrador (DATABASE_URL) para preparar y comprobar datos en los tests. Los tests
// escriben y leen en los esquemas de varios servicios (comercios, usuarios, caja simulada…), y el rol
// de table-payments solo puede tocar el suyo (MIGRACION §3.4). Se cierra al acabar cada fichero
// (setup-admin-db.ts).
import { createDatabase, type Database } from '../src/db/client.js';
import { loadEnv } from '../src/config/env.js';

let conn: ReturnType<typeof createDatabase> | undefined;

export function adminDb(): Database {
  if (!conn) {
    loadEnv();
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('Falta DATABASE_URL (administrador) en .env.local');
    conn = createDatabase(url);
  }
  return conn.db;
}

export async function closeAdminDb(): Promise<void> {
  await conn?.pool.end();
  conn = undefined;
}
