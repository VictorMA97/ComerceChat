import { Module } from '@nestjs/common';
import {
  HealthController,
  OutboxModule,
  QueueModule,
  RealtimePublisherModule,
  RedisModule,
  ThrottlingModule,
} from '@comercechat/service-kit';
import { IdentityClientModule } from './clients/identity.module.js';
import { LoyaltyClientModule } from './clients/loyalty.module.js';
import { VenuesClientModule } from './clients/venues.module.js';
import { ConfigModule } from './config/config.module.js';
import { DbModule } from './db/db.module.js';
import { paymentsOutboxEvents } from './schema/platform.js';
import { PaymentsModule } from './payments/payments.module.js';
import { PosModule } from './pos/pos.module.js';
import { TablesModule } from './tables/tables.module.js';
import { TablePaymentsPublicModule } from './public/table-payments-public.module.js';

@Module({
  imports: [
    ConfigModule,
    DbModule,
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
