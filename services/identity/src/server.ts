import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { configureApp, startService } from '@comercechat/service-kit';
import { AppModule } from './app.module.js';
import { type Env, loadEnv } from './config/env.js';

/** Configuración HTTP común del servicio (servidor y tests de la API, que lo levantan en proceso). */
export function configureIdentityApp(app: INestApplication): void {
  configureApp(app, loadEnv(), {
    title: 'ComerceChat · identity',
    description:
      'Sesiones del panel y del comensal (ADR-024, ADR-025). Se llama a través del gateway.',
  });
}

export async function createIdentityApp(opts: { logger?: false } = {}): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule, { logger: opts.logger });
  configureIdentityApp(app);
  return app;
}

/** Arranca el servicio según `PROCESS_ROLE` (HTTP, worker o ambos), tras la telemetría. */
export function startServer(
  env: Env,
  stopTelemetry: () => Promise<void>,
): Promise<INestApplication> {
  return startService({
    appModule: AppModule,
    label: 'Servicio identity',
    port: env.IDENTITY_PORT,
    env,
    stopTelemetry,
    configure: configureIdentityApp,
  });
}
