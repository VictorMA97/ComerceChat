import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { configureApp, startService } from '@comercechat/service-kit';
import { AppModule } from './app.module.js';
import { type Env, loadEnv } from './config/env.js';

/** Configuración HTTP del servicio: prefijo, seguridad, errores y Swagger. */
function configureService(app: INestApplication): void {
  configureApp(app, loadEnv(), {
    title: 'Software de caja simulado',
    description:
      'Simulador del software de caja de la PoC (ARCHITECTURE §16.3). Nunca en producción.',
  });
}

/** Crea la app (sin escuchar). La usan `main.ts` y los tests de la API, que la levantan en proceso. */
export async function createFakePosApp(opts: { logger?: false } = {}): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule, { logger: opts.logger });
  configureService(app);
  return app;
}

/** Arranca el servicio según `PROCESS_ROLE` (HTTP, worker o ambos), tras la telemetría. */
export function startServer(
  env: Env,
  stopTelemetry: () => Promise<void>,
): Promise<INestApplication> {
  return startService({
    appModule: AppModule,
    label: 'Software de caja simulado',
    port: env.FAKE_POS_PORT,
    env,
    stopTelemetry,
    configure: configureService,
  });
}
