import { outboxEventsTable } from '@comercechat/service-kit/db';
import { identitySchema } from './pg-schema.js';

/** Outbox de identity, en su esquema (MIGRACION §3.4): auditoría de accesos y doble factor. */
export const identityOutboxEvents = outboxEventsTable(identitySchema);
