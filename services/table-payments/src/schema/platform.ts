import { idempotencyKeysTable, outboxEventsTable } from '@comercechat/service-kit/db';
import { paymentsSchema } from './pg-schema.js';

/** Outbox de table-payments, en su esquema (MIGRACION §3.4): pagos capturados, cupones y auditoría. */
export const paymentsOutboxEvents = outboxEventsTable(paymentsSchema);

/** Idempotency-Key de las sesiones de pago (ADR-015), en su esquema. */
export const paymentsIdempotencyKeys = idempotencyKeysTable(paymentsSchema);
