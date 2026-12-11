import { type INestApplication, Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { configureApp } from '@comercechat/service-kit';
import { AppModule } from './app.module.js';
import { loadEnv } from './config/env.js';

/** Crea la app (sin escuchar). La usan `main.ts` y los tests de la API, que la levantan en proceso. */
export async function createRealtimeApp(opts: { logger?: false } = {}): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule, { logger: opts.logger });
  configureApp(app, loadEnv(), {
    title: 'ComerceChat · realtime',
    description: 'Avisos en tiempo real por SSE (ARCHITECTURE §12). Se llama a través del gateway.',
  });
  return app;
}

export async function startServer(): Promise<void> {
  const app = await createRealtimeApp();
  const port = loadEnv().REALTIME_PORT;
  await app.listen(port);
  Logger.log(`Servicio realtime en http://localhost:${port}/v1`, 'Bootstrap');
}
