import { Global, Module } from '@nestjs/common';
import {
  HealthController,
  OutboxModule,
  QueueModule,
  RedisModule,
  ThrottlingModule,
  DatabaseModule,
} from '@comercechat/service-kit';
import { AuthModule } from './auth/auth.module.js';
import { ENV, loadEnv, type Env } from './config/env.js';
import * as schema from './schema/index.js';
import { identityOutboxEvents } from './schema/outbox.js';
import { UsersModule } from './users/users.module.js';
import { VenuesClient, venuesClientProvider } from './venues-client.js';

@Global()
@Module({
  providers: [{ provide: ENV, useFactory: loadEnv }, venuesClientProvider, VenuesClient],
  exports: [ENV, VenuesClient],
})
class ConfigModule {}

/**
 * Servicio identity (MS F5): sesiones del panel (contraseña, doble factor TOTP, ADR-025) y del
 * comensal (código de un solo uso, ADR-024), consentimientos y validación de sesiones para el resto
 * de servicios (`/v1/internal/sessions/*`). Su auditoría sale por su propio outbox.
 */
@Module({
  imports: [
    ConfigModule,
    DatabaseModule.forRoot({ url: (env: Env) => env.IDENTITY_DATABASE_URL, schema }),
    RedisModule,
    ThrottlingModule,
    QueueModule,
    OutboxModule.forRoot(identityOutboxEvents),
    AuthModule,
    UsersModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
