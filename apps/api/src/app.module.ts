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
import { VenuesClientModule } from './clients/venues.module.js';
import { ConfigModule } from './config/config.module.js';
import { DbModule } from './db/db.module.js';
import { PaymentsModule } from './table-payments/payments/payments.module.js';
import { PosModule } from './pos/pos.module.js';
import { TablesModule } from './table-payments/tables/tables.module.js';
import { LoyaltyModule } from './loyalty/loyalty.module.js';
import { LoyaltyPublicModule } from './loyalty/public/loyalty-public.module.js';
import { TablePaymentsPublicModule } from './table-payments/public/table-payments-public.module.js';

@Module({
  imports: [
    ConfigModule,
    DbModule,
    RedisModule,
    ThrottlingModule,
    QueueModule,
    RealtimePublisherModule,
    OutboxModule.forRoot(),
    IdentityClientModule,
    VenuesClientModule,
    TablePaymentsPublicModule,
    LoyaltyPublicModule,
    LoyaltyModule,
    PosModule,
    TablesModule,
    PaymentsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
