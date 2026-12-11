import { type INestApplication, Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { configureApp } from '@comercechat/service-kit';
import { AppModule } from './app.module.js';
import { loadEnv } from './config/env.js';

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

export async function startServer(): Promise<void> {
  const app = await createVenuesApp();
  const port = loadEnv().MERCHANT_VENUES_PORT;
  await app.listen(port);
  Logger.log(`Servicio merchant-venues en http://localhost:${port}/v1`, 'Bootstrap');
}
