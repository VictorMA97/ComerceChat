import { pgSchema } from 'drizzle-orm/pg-core';

/** Esquema de Postgres del servicio identity (ADR-029). Solo este servicio usa sus tablas. */
export const identitySchema = pgSchema('identity');
