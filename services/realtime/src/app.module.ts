import { Global, Module } from '@nestjs/common';
import { httpMerchantSessionVerifier } from '@comercechat/auth-client';
import { RedisModule, ThrottlingModule } from '@comercechat/service-kit';
import { ENV, loadEnv } from './config/env.js';
import { RealtimeHealthController } from './health.controller.js';
import { MerchantEventsController, TableEventsController } from './realtime.controller.js';
import { RealtimeService } from './realtime.service.js';
import { VenuesClient, venuesClientProvider } from './venues-client.js';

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
    venuesClientProvider,
    VenuesClient,
    // El panel llama con la sesión del comercio: se valida en identity por HTTP.
    httpMerchantSessionVerifier,
  ],
})
export class AppModule {}
