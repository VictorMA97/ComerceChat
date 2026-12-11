import { Global, Injectable, Logger, Module } from '@nestjs/common';
import {
  type Consumer,
  type DomainEvents,
  type DomainEventType,
  domainEventsQueue,
  SUBSCRIPTIONS,
} from '@comercechat/contracts';
import { QueueModule } from '../queue/queue.module.js';
import { QueueService } from '../queue/queue.service.js';

export interface DomainEventJob<T extends DomainEventType = DomainEventType> {
  outboxId: string;
  type: T;
  aggregate: string;
  aggregateId: string;
  payload: DomainEvents[T];
}

type Handler = (event: DomainEventJob) => Promise<void>;

/**
 * Recibe los eventos de dominio de la cola de un contexto (`domain-events-<consumidor>`, ADR-029) y
 * los despacha a sus manejadores. No lee ningún outbox: lo usan tanto `OutboxRelayService` como los
 * servicios que solo consumen eventos (audit, analytics), sin tabla `outbox_events` propia.
 */
@Injectable()
export class DomainEventsConsumer {
  private readonly logger = new Logger(DomainEventsConsumer.name);
  private readonly handlers = new Map<Consumer, Map<DomainEventType, Handler[]>>();

  constructor(private readonly queues: QueueService) {}

  /**
   * Suscribe un manejador de `consumer` a un tipo de evento. Debe figurar en `SUBSCRIPTIONS` y ser
   * idempotente: puede ejecutarse más de una vez. Llamar en `onModuleInit`.
   */
  on<T extends DomainEventType>(
    consumer: Consumer,
    type: T,
    handler: (event: DomainEventJob<T>) => Promise<void>,
  ): void {
    if (!SUBSCRIPTIONS[type].includes(consumer)) {
      throw new Error(`${consumer} no está suscrito a ${type}: añádelo en contracts/events.ts`);
    }
    let byType = this.handlers.get(consumer);
    if (!byType) {
      byType = new Map();
      this.handlers.set(consumer, byType);
      this.queues.registerWorker(domainEventsQueue(consumer), (job) =>
        this.dispatch(consumer, job.data as DomainEventJob),
      );
    }
    byType.set(type, [...(byType.get(type) ?? []), handler as Handler]);
  }

  private async dispatch(consumer: Consumer, event: DomainEventJob): Promise<void> {
    const handlers = this.handlers.get(consumer)?.get(event.type) ?? [];
    if (handlers.length === 0) {
      // Suscrito en el catálogo pero sin manejador en este proceso: se descarta con aviso.
      this.logger.warn(
        `${consumer} no tiene manejador para ${event.type} (evento ${event.outboxId})`,
      );
      return;
    }
    for (const handler of handlers) await handler(event);
  }
}

/** Colas y consumidor de eventos, sin outbox: para los servicios que solo reciben eventos. */
@Global()
@Module({
  imports: [QueueModule],
  providers: [DomainEventsConsumer],
  exports: [DomainEventsConsumer, QueueModule],
})
export class DomainEventsModule {}
