import { Global, Module } from '@nestjs/common';
import { HttpMerchantSessionVerifier, MERCHANT_SESSION_VERIFIER } from '@comercechat/auth-client';
import { type InternalHttpClient, RedisModule, ThrottlingModule } from '@comercechat/service-kit';
import { ENV, loadEnv } from './config/env.js';
import { RealtimeHealthController } from './health.controller.js';
import { MerchantEventsController, TableEventsController } from './realtime.controller.js';
import { RealtimeService } from './realtime.service.js';
import { API_CLIENT, apiClientProvider, VenuesClient } from './venues-client.js';

@Global()
@Module({ providers: [{ provide: ENV, useFactory: loadEnv }], exports: [ENV] })
class ConfigModule {}

/**
 * Servicio realtime (MS F4, ARCHITECTURE §12): reparte por SSE los avisos que cualquier servicio
 * publica en Redis con `RealtimePublisher`. Sin tablas: resuelve el QR y los locales del comercio
 * en merchant-venues y la sesión del panel en identity.
 */
@Module({
  imports: [ConfigModule, RedisModule, ThrottlingModule],
  controllers: [TableEventsController, MerchantEventsController, RealtimeHealthController],
  providers: [
    RealtimeService,
    apiClientProvider,
    VenuesClient,
    {
      provide: MERCHANT_SESSION_VERIFIER,
      inject: [API_CLIENT],
      useFactory: (api: InternalHttpClient) => new HttpMerchantSessionVerifier(api),
    },
  ],
})
export class AppModule {}
