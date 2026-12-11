import { Global, Module } from '@nestjs/common';
import {
  HealthController,
  QueueModule,
  RedisModule,
  DatabaseModule,
} from '@comercechat/service-kit';
import { ENV, loadEnv, type Env } from './config/env.js';
import * as schema from './db/schema.js';
import { FakePspController } from './fake-psp.controller.js';
import { FakePspService } from './fake-psp.service.js';
import { FakePspInternalController } from './internal.controller.js';

@Global()
@Module({ providers: [{ provide: ENV, useFactory: loadEnv }], exports: [ENV] })
class ConfigModule {}

/** PSP simulado (ARCHITECTURE §16.3): hace de sistema externo; nunca en producción (ADR-018). */
@Module({
  imports: [
    ConfigModule,
    DatabaseModule.forRoot({ url: (env: Env) => env.FAKE_PSP_DATABASE_URL, schema }),
    RedisModule,
    QueueModule,
  ],
  controllers: [FakePspController, FakePspInternalController, HealthController],
  providers: [FakePspService],
})
export class AppModule {}
