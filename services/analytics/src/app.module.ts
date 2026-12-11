import { Global, Module } from '@nestjs/common';
import { HttpMerchantSessionVerifier, MERCHANT_SESSION_VERIFIER } from '@comercechat/auth-client';
import {
  DomainEventsModule,
  HealthController,
  InternalHttpClient,
  RedisModule,
  ThrottlingModule,
} from '@comercechat/service-kit';
import { AnalyticsController } from './analytics.controller.js';
import { AnalyticsService } from './analytics.service.js';
import { ENV, type Env, loadEnv } from './config/env.js';
import { DbModule } from './db/db.module.js';

@Global()
@Module({ providers: [{ provide: ENV, useFactory: loadEnv }], exports: [ENV] })
class ConfigModule {}

/**
 * Servicio analytics (MS F4): mantiene su modelo de lectura (`payment_facts`) con los eventos de
 * table-payments y sirve la analítica del panel (FR-ANA-01).
 */
@Module({
  imports: [ConfigModule, DbModule, RedisModule, ThrottlingModule, DomainEventsModule],
  controllers: [AnalyticsController, HealthController],
  providers: [
    AnalyticsService,
    // El panel llama con la sesión del comercio: se valida en identity por HTTP.
    {
      provide: MERCHANT_SESSION_VERIFIER,
      inject: [ENV],
      useFactory: (env: Env) =>
        new HttpMerchantSessionVerifier(
          new InternalHttpClient('identity', env.API_INTERNAL_URL, env.INTERNAL_SERVICE_SECRET),
        ),
    },
  ],
})
export class AppModule {}
