import { outboxEventsTable } from '@comercechat/service-kit/db';
import { venuesSchema } from './pg-schema.js';

/** Outbox de merchant-venues, en su esquema (MIGRACION §3.4): QR revocados y auditoría. */
export const venuesOutboxEvents = outboxEventsTable(venuesSchema);
