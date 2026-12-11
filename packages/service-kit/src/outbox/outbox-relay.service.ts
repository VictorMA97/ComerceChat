import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { asc, inArray, isNull } from 'drizzle-orm';
import {
  type Consumer,
  type DomainEvents,
  type DomainEventType,
  domainEventsQueue,
  SUBSCRIPTIONS,
} from '@comercechat/contracts';
import { safeErrorForLog } from '../common/safe-error.js';
import { DB, type Database } from '../db/database.js';
import { outboxEvents, type OutboxTable } from '../db/platform.js';
import { QueueService } from '../queue/queue.service.js';
import type { NewJob } from '../queue/queue.types.js';
import { type DomainEventJob, DomainEventsConsumer } from './domain-events-consumer.js';
import { OUTBOX_TABLE } from './outbox.service.js';

const RELAY_INTERVAL_MS = 300;
const BATCH = 100;

/**
 * Publica los eventos del outbox (ARCHITECTURE §5) en la cola de cada contexto suscrito
 * (`SUBSCRIPTIONS`, ADR-029) y despacha cada cola a los manejadores de ese contexto. El jobId lleva
 * el evento y el consumidor: en BullMQ, publicar dos veces no duplica el trabajo; con SQS no hay
 * deduplicación y la garantía es que los manejadores sean idempotentes (ADR-026).
 */
@Injectable()
export class OutboxRelayService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(OutboxRelayService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly queues: QueueService,
    @Inject(OUTBOX_TABLE) private readonly table: OutboxTable = outboxEvents,
    private readonly consumer: DomainEventsConsumer = new DomainEventsConsumer(queues),
  ) {}

  /** Suscribe un manejador a los eventos de `consumer` (ver `DomainEventsConsumer.on`). */
  on<T extends DomainEventType>(
    consumer: Consumer,
    type: T,
    handler: (event: DomainEventJob<T>) => Promise<void>,
  ): void {
    this.consumer.on(consumer, type, handler);
  }

  onApplicationBootstrap(): void {
    if (!this.queues.runsWorkers) return;
    this.timer = setInterval(() => void this.relay(), RELAY_INTERVAL_MS);
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  /** Publica un lote de eventos pendientes. Público para los tests. */
  async relay(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      return await this.db.transaction(async (tx) => {
        const pending = await tx
          .select()
          .from(this.table)
          .where(isNull(this.table.publishedAt))
          .orderBy(asc(this.table.createdAt))
          .limit(BATCH)
          .for('update', { skipLocked: true });
        if (pending.length === 0) return 0;
        const byQueue = new Map<Consumer, NewJob[]>();
        for (const e of pending) {
          const consumers = SUBSCRIPTIONS[e.type as DomainEventType];
          if (!consumers) {
            this.logger.error(`Evento ${e.id} de tipo desconocido (${e.type}): no se publica`);
            continue;
          }
          const data: DomainEventJob = {
            outboxId: e.id,
            type: e.type as DomainEventType,
            aggregate: e.aggregate,
            aggregateId: e.aggregateId,
            payload: e.payload as DomainEvents[DomainEventType],
          };
          for (const consumer of consumers) {
            byQueue.set(consumer, [
              ...(byQueue.get(consumer) ?? []),
              {
                name: e.type,
                data,
                opts: { jobId: `${e.id}-${consumer}`, attempts: 10, backoffMs: 2_000 },
                // El trabajo continúa la traza de quien creó el evento, no la del relé.
                trace: e.traceContext ?? undefined,
              },
            ]);
          }
        }
        for (const [consumer, jobs] of byQueue) {
          await this.queues.addBulk(domainEventsQueue(consumer), jobs);
        }
        await tx
          .update(this.table)
          .set({ publishedAt: new Date() })
          .where(
            inArray(
              this.table.id,
              pending.map((e) => e.id),
            ),
          );
        return pending.length;
      });
    } catch (err) {
      this.logger.error(`Error publicando el outbox: ${safeErrorForLog(err)}`);
      return 0;
    } finally {
      this.running = false;
    }
  }
}
