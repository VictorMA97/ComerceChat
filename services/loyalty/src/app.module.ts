import { Global, Module } from '@nestjs/common';
import {
  httpMerchantSessionVerifier,
  httpUserSessionVerifier,
  MERCHANT_SESSION_VERIFIER,
  USER_SESSION_VERIFIER,
} from '@comercechat/auth-client';
import {
  HealthController,
  OutboxModule,
  QueueModule,
  RedisModule,
  ThrottlingModule,
  DatabaseModule,
} from '@comercechat/service-kit';
import { PaymentsClient, paymentsClientProvider } from './clients/payments-client.js';
import { VenuesClient, venuesClientProvider } from './clients/venues-client.js';
import { ENV, loadEnv, type Env } from './config/env.js';
import * as schema from './schema/index.js';
import { LoyaltyModule } from './loyalty/loyalty.module.js';
import { LoyaltyPublicModule } from './public/loyalty-public.module.js';
import { loyaltyOutboxEvents } from './schema/outbox.js';

@Global()
@Module({
  providers: [
    { provide: ENV, useFactory: loadEnv },
    venuesClientProvider,
    VenuesClient,
    paymentsClientProvider,
    PaymentsClient,
    // Panel (promociones) y comensal (puntos, canjes): las sesiones se validan en identity.
    httpMerchantSessionVerifier,
    httpUserSessionVerifier,
  ],
  exports: [ENV, VenuesClient, PaymentsClient, MERCHANT_SESSION_VERIFIER, USER_SESSION_VERIFIER],
})
class ConfigModule {}

/**
 * Servicio loyalty (MS F6): programas de puntos, recompensas, promociones y emisión de cupones
 * (FR-LOY-*, FR-CPN-01). Recibe `PaymentCaptured.v1` y `CouponRedeemed.v1`; sus cupones y su
 * auditoría salen por su propio outbox, y table-payments los crea al recibir `CouponIssued.v1`.
 */
@Module({
  imports: [
    ConfigModule,
    DatabaseModule.forRoot({ url: (env: Env) => env.LOYALTY_DATABASE_URL, schema }),
    RedisModule,
    ThrottlingModule,
    QueueModule,
    OutboxModule.forRoot(loyaltyOutboxEvents),
    LoyaltyPublicModule,
    LoyaltyModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
