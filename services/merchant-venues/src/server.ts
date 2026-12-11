import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { configureApp, startService } from '@comercechat/service-kit';
import { AppModule } from './app.module.js';
import { type Env, loadEnv } from './config/env.js';

/** Configuración HTTP común del servicio (servidor y tests de la API, que lo levantan en proceso). */
export function configureVenuesApp(app: INestApplication): void {
  configureApp(app, loadEnv(), {
    title: 'ComerceChat · merchant-venues',
    description:
      'Comercios, locales, mesas y QR estáticos (FR-MER-01, FR-QR-01). Se llama a través del gateway.',
  });
}

export async function createVenuesApp(opts: { logger?: false } = {}): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule, { logger: opts.logger });
  configureVenuesApp(app);
  return app;
}

/** Arranca el servicio según `PROCESS_ROLE` (HTTP, worker o ambos), tras la telemetría. */
export function startServer(
  env: Env,
  stopTelemetry: () => Promise<void>,
): Promise<INestApplication> {
  return startService({
    appModule: AppModule,
    label: 'Servicio merchant-venues',
    port: env.MERCHANT_VENUES_PORT,
    env,
    stopTelemetry,
    configure: configureVenuesApp,
  });
}
