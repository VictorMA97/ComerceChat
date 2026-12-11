import { type INestApplication, Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { configureApp } from '@comercechat/service-kit';
import { AppModule } from './app.module.js';
import { loadEnv } from './config/env.js';

/** Configuración HTTP común del servicio (servidor y tests de la API, que lo levantan en proceso). */
export function configureLoyaltyApp(app: INestApplication): void {
  configureApp(app, loadEnv(), {
    title: 'ComerceChat · loyalty',
    description:
      'Puntos, recompensas, promociones y cupones del comercio (FR-LOY-*, FR-CPN-01). Se llama a través del gateway.',
  });
}

export async function createLoyaltyApp(opts: { logger?: false } = {}): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule, { logger: opts.logger });
  configureLoyaltyApp(app);
  return app;
}

export async function startServer(): Promise<void> {
  const app = await createLoyaltyApp();
  const port = loadEnv().LOYALTY_PORT;
  await app.listen(port);
  Logger.log(`Servicio loyalty en http://localhost:${port}/v1`, 'Bootstrap');
}
