import {
  type INestApplication,
  Logger,
  Module,
  type OnApplicationShutdown,
  type Type,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { Env } from '../config/base-env.js';

export interface StartServiceOptions {
  /** Módulo raíz del servicio (`AppModule`). */
  appModule: Type<unknown>;
  /** Cómo se presenta en el log de arranque, p. ej. «Servicio identity». */
  label: string;
  /** Puerto HTTP del servicio. No se usa con `PROCESS_ROLE=worker`. */
  port: number;
  env: Pick<Env, 'PROCESS_ROLE' | 'TELEMETRY'>;
  /** La que devuelve `startTelemetry`: vacía las trazas pendientes al apagar. */
  stopTelemetry: () => Promise<void>;
  /** Configuración HTTP del servicio (`configureApp` con su título). */
  configure: (app: INestApplication) => void;
  /** Cuerpo en bruto en `req.rawBody` (webhooks firmados, ADR-015). */
  rawBody?: boolean;
}

/**
 * Arranca un servicio según `PROCESS_ROLE` (ARCHITECTURE §2): `all` o `http` escuchan en su puerto;
 * `worker` solo inicia la app (colas y tareas, sin HTTP). Al apagarla (SIGTERM, con los shutdown
 * hooks de `configureApp`) vacía las trazas pendientes. Se importa después de la telemetría.
 */
export async function startService(opts: StartServiceOptions): Promise<INestApplication> {
  @Module({ imports: [opts.appModule] })
  class RootModule implements OnApplicationShutdown {
    async onApplicationShutdown(): Promise<void> {
      await opts.stopTelemetry().catch(() => undefined);
    }
  }

  const app = await NestFactory.create(RootModule, { rawBody: opts.rawBody ?? false });
  opts.configure(app);
  const role = opts.env.PROCESS_ROLE;
  if (role === 'worker') {
    await app.init();
    Logger.log(`${opts.label}: proceso worker arrancado (sin HTTP)`, 'Bootstrap');
  } else {
    await app.listen(opts.port);
    Logger.log(
      `${opts.label} en http://localhost:${opts.port}/v1 · rol ${role}` +
        (opts.env.TELEMETRY === 'on' ? ' · trazas OpenTelemetry activas' : ''),
      'Bootstrap',
    );
  }
  return app;
}
