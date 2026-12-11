import { Global, Module } from '@nestjs/common';
import { httpMerchantSessionVerifier } from '@comercechat/auth-client';
import {
  DomainEventsModule,
  HealthController,
  RedisModule,
  ThrottlingModule,
} from '@comercechat/service-kit';
import { MerchantAuditController } from './audit.controller.js';
import { AuditService } from './audit.service.js';
import { ENV, loadEnv } from './config/env.js';
import { DbModule } from './db/db.module.js';
import { IdentityClient, identityClientProvider } from './identity-client.js';

@Global()
@Module({ providers: [{ provide: ENV, useFactory: loadEnv }], exports: [ENV] })
class ConfigModule {}

/**
 * Servicio audit (MS F4): guarda en `audit_logs` las entradas que todos los servicios publican con
 * `AuditRecorded.v1` y sirve el registro de actividad del comercio (ADR-028).
 */
@Module({
  imports: [ConfigModule, DbModule, RedisModule, ThrottlingModule, DomainEventsModule],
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
