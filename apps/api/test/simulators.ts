import type { INestApplication } from '@nestjs/common';
import { createAnalyticsApp } from '@comercechat/analytics';
import { createAuditApp } from '@comercechat/audit';
import { createRealtimeApp } from '@comercechat/realtime';
import { createFakePosApp } from '@comercechat/fake-pos';
import { createFakePspApp } from '@comercechat/fake-psp';
import request from 'supertest';

/** Puerto reservado para la API de este fichero de tests (setup-ports.ts). */
export const apiPort = () => Number(process.env.TEST_API_PORT);

/** Peticiones directas al PSP simulado (su página de pago, como haría la web QR). */
export const fakePsp = () => request(process.env.FAKE_PSP_URL!);

/** Peticiones directas al simulador de caja (su pantalla del panel, como haría el panel). */
export const fakePos = () => request(process.env.FAKE_POS_URL!);

/** Peticiones al servicio audit (registro de actividad), como las enrutaría el gateway. */
export const audit = () => request(process.env.TEST_AUDIT_URL!);

/** Peticiones al servicio analytics (analítica del panel), como las enrutaría el gateway. */
export const analytics = () => request(process.env.TEST_ANALYTICS_URL!);

/** URL del servicio realtime (SSE) de este fichero de tests. */
export const realtimeUrl = () => process.env.TEST_REALTIME_URL!;

const FACTORIES: [string, (opts: { logger: false }) => Promise<INestApplication>][] = [
  ['FAKE_PSP_URL', createFakePspApp],
  ['FAKE_POS_URL', createFakePosApp],
  ['TEST_AUDIT_URL', createAuditApp],
  ['TEST_ANALYTICS_URL', createAnalyticsApp],
  ['TEST_REALTIME_URL', createRealtimeApp],
];

/**
 * Levanta en este proceso los servicios que ya no son parte de la API (MS F3: simuladores; MS F4:
 * audit, analytics y realtime), en los puertos que reservó setup-ports.ts. Llamar en el beforeAll,
 * antes de crear la app de la API.
 */
export async function startServices(): Promise<{ close: () => Promise<void> }> {
  const apps: INestApplication[] = [];
  for (const [urlVar, create] of FACTORIES) {
    const app = await create({ logger: false });
    await app.listen(new URL(process.env[urlVar]!).port);
    apps.push(app);
  }
  return { close: async () => void (await Promise.all(apps.map((a) => a.close()))) };
}
