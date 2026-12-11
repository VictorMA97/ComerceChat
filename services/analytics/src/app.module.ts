import { Global, Module } from '@nestjs/common';
import { httpMerchantSessionVerifier } from '@comercechat/auth-client';
import {
  DomainEventsModule,
  HealthController,
  RedisModule,
  ThrottlingModule,
  DatabaseModule,
} from '@comercechat/service-kit';
import { AnalyticsController } from './analytics.controller.js';
import { AnalyticsService } from './analytics.service.js';
import { ENV, loadEnv, type Env } from './config/env.js';
import * as schema from './db/schema.js';

@Global()
@Module({ providers: [{ provide: ENV, useFactory: loadEnv }], exports: [ENV] })
class ConfigModule {}

/**
 * Servicio analytics (MS F4): mantiene su modelo de lectura (`payment_facts`) con los eventos de
 * table-payments y sirve la analítica del panel (FR-ANA-01).
 */
@Module({
  imports: [
    ConfigModule,
    DatabaseModule.forRoot({ url: (env: Env) => env.ANALYTICS_DATABASE_URL, schema }),
    RedisModule,
    ThrottlingModule,
    DomainEventsModule,
  ],
  controllers: [AnalyticsController, HealthController],
  providers: [
    AnalyticsService,
    // El panel llama con la sesión del comercio: se valida en identity por HTTP.
    httpMerchantSessionVerifier,
  ],
})
export class AppModule {}
