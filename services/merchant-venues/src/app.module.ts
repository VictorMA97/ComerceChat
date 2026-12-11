import { Global, Module } from '@nestjs/common';
import { httpMerchantSessionVerifier, MERCHANT_SESSION_VERIFIER } from '@comercechat/auth-client';
import { POS_CONNECTOR } from '@comercechat/pos-connectors';
import {
  HealthController,
  OutboxModule,
  QueueModule,
  RedisModule,
  ThrottlingModule,
  DatabaseModule,
} from '@comercechat/service-kit';
import { IdentityClient, identityClientProvider } from './clients/identity-client.js';
import { posConnectorProvider } from './clients/pos.provider.js';
import { ENV, loadEnv, type Env } from './config/env.js';
import * as schema from './schema/index.js';
import { MerchantsModule } from './merchants/merchants.module.js';
import { VenuesPublicModule } from './public/venues-public.module.js';
import { QrModule } from './qr/qr.module.js';
import { venuesOutboxEvents } from './schema/outbox.js';
import { VenuesModule } from './venues/venues.module.js';

@Global()
@Module({
  providers: [
    { provide: ENV, useFactory: loadEnv },
    identityClientProvider,
    IdentityClient,
    posConnectorProvider,
    // El panel llama con la sesión del comercio: se valida en identity por HTTP.
    httpMerchantSessionVerifier,
  ],
  exports: [ENV, IdentityClient, POS_CONNECTOR, MERCHANT_SESSION_VERIFIER],
})
class ConfigModule {}

/**
 * Servicio merchant-venues (MS F5): registro de comercios, locales, mesas y QR estáticos (emisión,
 * firma, resolución y revocación), y su directorio para el resto de servicios
 * (`/v1/internal/venues/*`). Sus eventos (QR revocados, auditoría) salen por su propio outbox.
 */
@Module({
  imports: [
    ConfigModule,
    DatabaseModule.forRoot({
      url: (env: Env) => env.MERCHANT_VENUES_DATABASE_URL,
      schema,
      maxConnections: 10,
    }),
    RedisModule,
    ThrottlingModule,
    QueueModule,
    OutboxModule.forRoot(venuesOutboxEvents),
    VenuesPublicModule,
    MerchantsModule,
    VenuesModule,
    QrModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
