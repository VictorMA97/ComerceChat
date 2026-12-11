import type { INestApplication } from '@nestjs/common';
import { configureApp, startService } from '@comercechat/service-kit';
import { AppModule } from './app.module.js';
import type { Env } from './config/env.js';

/** Configuración HTTP común del servicio (servidor y tests, que lo levantan en proceso). */
export function configureTablePaymentsApp(app: INestApplication, env: Env): void {
  configureApp(app, env, {
    title: 'ComerceChat · table-payments',
    description:
      'Cuenta de la mesa, reparto, pago, QR de cobro y cupones (ARCHITECTURE §11). Errores en formato RFC 9457. Se llama a través del gateway.',
  });
}

/** Levanta table-payments (o solo los workers, según PROCESS_ROLE). Se importa después de la telemetría. */
export function startServer(
  env: Env,
  stopTelemetry: () => Promise<void>,
): Promise<INestApplication> {
  return startService({
    appModule: AppModule,
    label: 'Servicio table-payments',
    port: env.TABLE_PAYMENTS_PORT,
    env,
    stopTelemetry,
    configure: (app) => configureTablePaymentsApp(app, env),
    // Los webhooks del PSP se verifican sobre el cuerpo en bruto (ADR-015).
    rawBody: true,
  });
}
