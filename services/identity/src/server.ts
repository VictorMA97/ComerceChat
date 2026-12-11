import { type INestApplication, Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { configureApp } from '@comercechat/service-kit';
import { AppModule } from './app.module.js';
import { loadEnv } from './config/env.js';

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

export async function startServer(): Promise<void> {
  const app = await createIdentityApp();
  const port = loadEnv().IDENTITY_PORT;
  await app.listen(port);
  Logger.log(`Servicio identity en http://localhost:${port}/v1`, 'Bootstrap');
}
