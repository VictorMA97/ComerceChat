import { Global, Module } from '@nestjs/common';
import {
  HealthController,
  OutboxModule,
  QueueModule,
  RealtimePublisherModule,
  RedisModule,
  ThrottlingModule,
  DatabaseModule,
} from '@comercechat/service-kit';
import { IdentityClientModule } from './clients/identity.module.js';
import { LoyaltyClientModule } from './clients/loyalty.module.js';
import { VenuesClientModule } from './clients/venues.module.js';
import { ENV, loadEnv, type Env } from './config/env.js';
import * as schema from './schema/index.js';
import { paymentsOutboxEvents } from './schema/outbox.js';
import { PaymentsModule } from './payments/payments.module.js';
import { PosModule } from './pos/pos.module.js';
import { TablesModule } from './tables/tables.module.js';
import { TablePaymentsPublicModule } from './public/table-payments-public.module.js';

@Global()
@Module({
  providers: [{ provide: ENV, useFactory: loadEnv }],
  exports: [ENV],
})
class ConfigModule {}

/**
 * Servicio table-payments (MS F6): cuenta de la mesa, reparto, pago, QR de cobro y cupones, con su
 * transacción ACID (ADR-022). No se parte (ADR-029).
 */
@Module({
  imports: [
    ConfigModule,
    DatabaseModule.forRoot({
      url: (env: Env) => env.TABLE_PAYMENTS_DATABASE_URL,
      schema,
      maxConnections: 10,
    }),
    RedisModule,
    ThrottlingModule,
    QueueModule,
    RealtimePublisherModule,
    OutboxModule.forRoot(paymentsOutboxEvents),
    IdentityClientModule,
    VenuesClientModule,
    LoyaltyClientModule,
    TablePaymentsPublicModule,
    PosModule,
    TablesModule,
    PaymentsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
