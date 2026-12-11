import { pgSchema } from 'drizzle-orm/pg-core';

/** Esquema de Postgres del servicio loyalty (ADR-029). Solo este servicio usa sus tablas. */
export const loyaltySchema = pgSchema('loyalty');
