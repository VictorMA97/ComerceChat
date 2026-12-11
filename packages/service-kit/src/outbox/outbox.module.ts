import { type DynamicModule, Module } from '@nestjs/common';
import { outboxEvents, type OutboxTable } from '../db/platform.js';
import { AuditEmitter } from './audit-emitter.js';
import { DomainEventsModule } from './domain-events-consumer.js';
import { OutboxRelayService } from './outbox-relay.service.js';
import { OUTBOX_TABLE, OutboxService } from './outbox.service.js';

const SERVICES = [OutboxService, OutboxRelayService, AuditEmitter];

/** Outbox, su relé y la auditoría (ADR-029). `forRoot(tabla)`: el outbox del esquema del servicio. */
@Module({})
export class OutboxModule {
  static forRoot(table: OutboxTable = outboxEvents): DynamicModule {
    return {
      module: OutboxModule,
      global: true,
      imports: [DomainEventsModule],
      providers: [...SERVICES, { provide: OUTBOX_TABLE, useValue: table }],
      exports: [...SERVICES, OUTBOX_TABLE],
    };
  }
}
