import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type * as schema from '../schema/index.js';

/** Conexión de Drizzle con las tablas del servicio (la crea `DatabaseModule`, service-kit). */
export type Database = NodePgDatabase<typeof schema>;
/** Tipo de una transacción de Drizzle, para servicios que reciben `tx`. */
export type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

// Los mismos tokens que inyectan los módulos de @comercechat/service-kit.
export { DB, PG_POOL } from '@comercechat/service-kit/db';
