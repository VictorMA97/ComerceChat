import type { INestApplication } from '@nestjs/common';
import { configureApp } from '@comercechat/service-kit';
import type { Env } from './config/env.js';

/** Configuración HTTP del servicio (servidor y tests E2E): prefijo, seguridad, errores y Swagger. */
export function configureTablePaymentsApp(app: INestApplication, env: Env): void {
  configureApp(app, env, {
    title: 'ComerceChat · table-payments',
    description:
      'Cuenta de la mesa, reparto, pago, QR de cobro y cupones (ARCHITECTURE §11). Errores en formato RFC 9457. Se llama a través del gateway.',
  });
}
