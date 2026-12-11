import { Global, Module } from '@nestjs/common';
import { httpMerchantSessionVerifier } from '@comercechat/auth-client';
import {
  DomainEventsModule,
  HealthController,
  RedisModule,
  ThrottlingModule,
  DatabaseModule,
} from '@comercechat/service-kit';
import { MerchantAuditController } from './audit.controller.js';
import { AuditService } from './audit.service.js';
import { ENV, loadEnv, type Env } from './config/env.js';
import * as schema from './db/schema.js';
import { IdentityClient, identityClientProvider } from './identity-client.js';

@Global()
@Module({ providers: [{ provide: ENV, useFactory: loadEnv }], exports: [ENV] })
class ConfigModule {}

/**
 * Servicio audit (MS F4): guarda en `audit_logs` las entradas que todos los servicios publican con
 * `AuditRecorded.v1` y sirve el registro de actividad del comercio (ADR-028).
 */
@Module({
  imports: [
    ConfigModule,
    DatabaseModule.forRoot({ url: (env: Env) => env.AUDIT_DATABASE_URL, schema }),
    RedisModule,
    ThrottlingModule,
    DomainEventsModule,
  ],
  controllers: [MerchantAuditController, HealthController],
  providers: [
    AuditService,
    identityClientProvider,
    IdentityClient,
    // El panel llama con la sesión del comercio: se valida en identity por HTTP.
    httpMerchantSessionVerifier,
  ],
})
export class AppModule {}
