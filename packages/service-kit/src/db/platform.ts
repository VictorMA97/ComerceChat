import { sql } from 'drizzle-orm';
import {
  bigint,
  index,
  jsonb,
  type PgSchema,
  pgSchema,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { createdAt, id, updatedAt } from './columns.js';

/**
 * Tablas de infraestructura compartida (outbox e Idempotency-Key). En la PoC son comunes a todos los
 * contextos; al separar los servicios, cada uno tendrá las suyas en su esquema (MIGRACION §3.4).
 */
export const platformSchema = pgSchema('platform');

/**
 * Patrón outbox: los eventos de dominio se escriben en la misma transacción (ARCHITECTURE §5). Cada
 * servicio tiene su tabla en su esquema (MIGRACION §3.4): la declara con esta función en el esquema
 * de Drizzle (para sus migraciones) y se la pasa a `OutboxModule.forRoot`.
 */
export const outboxEventsTable = (schema: PgSchema<string>) =>
  schema.table(
    'outbox_events',
    {
      id: id(),
      aggregate: text('aggregate').notNull(),
      aggregateId: text('aggregate_id').notNull(),
      type: text('type').notNull(),
      payload: jsonb('payload').notNull(),
      /** Contexto de traza (W3C) de la operación que creó el evento, para seguirlo de punta a punta. */
      traceContext: jsonb('trace_context').$type<Record<string, string>>(),
      createdAt: createdAt(),
      publishedAt: timestamp('published_at', { withTimezone: true }),
    },
    (t) => [
      index('outbox_events_unpublished_idx')
        .on(t.createdAt)
        .where(sql`${t.publishedAt} is null`),
    ],
  );

export type OutboxTable = ReturnType<typeof outboxEventsTable>;

/** Outbox de lo que queda en la API (platform), hasta que cada servicio tenga el suyo. */
export const outboxEvents: OutboxTable = outboxEventsTable(platformSchema);

/** Respuestas guardadas por Idempotency-Key durante 24 h (ARCHITECTURE §11). */
export const idempotencyKeys = platformSchema.table(
  'idempotency_keys',
  {
    id: id(),
    scope: text('scope').notNull(),
    key: text('key').notNull(),
    requestHash: text('request_hash').notNull(),
    statusCode: bigint('status_code', { mode: 'number' }),
    response: jsonb('response'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('idempotency_keys_scope_key_uq').on(t.scope, t.key)],
);
