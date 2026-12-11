import { Global, Module } from '@nestjs/common';
import { httpMerchantSessionVerifier } from '@comercechat/auth-client';
import {
  HealthController,
  RealtimePublisherModule,
  RedisModule,
  DatabaseModule,
} from '@comercechat/service-kit';
import { apiClientProviders, PaymentsClient, VenuesClient } from './api-clients.js';
import { ENV, loadEnv, type Env } from './config/env.js';
import * as schema from './db/schema.js';
import { FakePosController } from './fake-pos.controller.js';
import { FakePosService } from './fake-pos.service.js';
import { FakePosInternalController } from './internal.controller.js';

@Global()
@Module({ providers: [{ provide: ENV, useFactory: loadEnv }], exports: [ENV] })
class ConfigModule {}

/**
 * Software de caja simulado (ARCHITECTURE §16.3), como servicio aparte (MS F3): la «pantalla del
 * TPV» del panel y la interfaz de caja que llama la API. Nunca en producción (ADR-018).
 */
@Module({
  imports: [
    ConfigModule,
    DatabaseModule.forRoot({ url: (env: Env) => env.FAKE_POS_DATABASE_URL, schema }),
    RedisModule,
    RealtimePublisherModule,
  ],
  controllers: [FakePosController, FakePosInternalController, HealthController],
  providers: [
    FakePosService,
    ...apiClientProviders,
    VenuesClient,
    PaymentsClient,
    // El panel llama con la sesión del comercio: se valida en identity por HTTP.
    httpMerchantSessionVerifier,
  ],
})
export class AppModule {}
