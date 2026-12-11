import { idempotencyKeysTable, outboxEventsTable } from '@comercechat/service-kit/db';
import { loyaltySchema } from './pg-schema.js';

/** Outbox de loyalty, en su esquema (MIGRACION §3.4): cupones emitidos y auditoría. */
export const loyaltyOutboxEvents = outboxEventsTable(loyaltySchema);

/** Idempotency-Key del canje de recompensas (ADR-015), en su esquema (MIGRACION §2.3, punto 9). */
export const loyaltyIdempotencyKeys = idempotencyKeysTable(loyaltySchema);
