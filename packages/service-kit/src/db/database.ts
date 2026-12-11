import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';

/**
 * Conexión de Drizzle tal como la usa este paquete: sin el esquema de la aplicación, que cada servicio
 * pasa al crearla. El paquete solo usa el constructor de consultas (`select`, `insert`…).
 */
export type Database = NodePgDatabase<Record<string, unknown>>;
/** Transacción de Drizzle, para métodos que reciben `tx`. */
export type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

/** Tokens de inyección de la conexión (Drizzle) y del pool de `pg`. */
export const DB = Symbol('DB');
export const PG_POOL = Symbol('PG_POOL');

/**
 * Pool de `pg` y conexión de Drizzle con el esquema de un servicio. La usan `DatabaseModule` y los
 * scripts y tests que necesitan una conexión fuera de Nest.
 */
export function createDatabase<S extends Record<string, unknown>>(
  url: string,
  schema: S,
  maxConnections = 5,
): { db: NodePgDatabase<S>; pool: pg.Pool } {
  const pool = new pg.Pool({ connectionString: url, max: maxConnections });
  return { db: drizzle(pool, { schema }), pool };
}
