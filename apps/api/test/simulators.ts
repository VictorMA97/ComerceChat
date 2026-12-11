import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  AppModule as IdentityModule,
  configureIdentityApp,
  OTP_SENDER,
  type OtpSender,
} from '@comercechat/identity';
import { createLoyaltyApp } from '@comercechat/loyalty';
import { createVenuesApp, QrService } from '@comercechat/merchant-venues';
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

/** Peticiones directas a identity (sesiones del panel y del comensal). */
export const identity = () => request(process.env.TEST_IDENTITY_URL!);

/** Peticiones directas a merchant-venues (comercios, locales, mesas y QR estáticos). */
export const venues = () => request(process.env.TEST_VENUES_URL!);

/** Peticiones directas a loyalty (puntos, recompensas y promociones). */
export const loyalty = () => request(process.env.TEST_LOYALTY_URL!);

/** Rutas de identity, merchant-venues y loyalty, como las enruta el gateway (deploy/gateway/default.conf.template). */
const IDENTITY_ROUTES =
  /^\/v1\/(auth\/(otp\/start|otp\/verify|logout)|merchant\/auth\/(login|mfa\/\w+|logout)|me|me\/consents)$/;
const VENUES_ROUTES =
  /^\/v1\/(merchant\/auth\/register|merchant\/me|merchant\/psp\/onboarding\/simulate|merchant\/locations(\/.*)?|merchant\/tables\/[^/]+\/qr\/regenerate|qr\/(?!dynamic$)[^/]+)$/;
const LOYALTY_ROUTES =
  /^\/v1\/(me\/loyalty|me\/claim|me\/rewards\/.+|merchant\/promotions(\/.*)?)$/;

/**
 * Peticiones como las haría el gateway: cada ruta va al servicio que la atiende (identity,
 * merchant-venues, loyalty o la API de este fichero). Sustituye a `request(app.getHttpServer())`.
 */
export function routed(app: () => INestApplication) {
  const to = (path: string) => {
    const p = path.split('?')[0]!;
    if (IDENTITY_ROUTES.test(p)) return request(process.env.TEST_IDENTITY_URL!);
    if (VENUES_ROUTES.test(p)) return request(process.env.TEST_VENUES_URL!);
    if (LOYALTY_ROUTES.test(p)) return request(process.env.TEST_LOYALTY_URL!);
    return request(app().getHttpServer());
  };
  return () => ({
    get: (path: string) => to(path).get(path),
    post: (path: string) => to(path).post(path),
    put: (path: string) => to(path).put(path),
    patch: (path: string) => to(path).patch(path),
    delete: (path: string) => to(path).delete(path),
  });
}

/** URL del servicio realtime (SSE) de este fichero de tests. */
export const realtimeUrl = () => process.env.TEST_REALTIME_URL!;

const FACTORIES: [string, (opts: { logger: false }) => Promise<INestApplication>][] = [
  ['FAKE_PSP_URL', createFakePspApp],
  ['FAKE_POS_URL', createFakePosApp],
  ['TEST_AUDIT_URL', createAuditApp],
  ['TEST_ANALYTICS_URL', createAnalyticsApp],
  ['TEST_REALTIME_URL', createRealtimeApp],
  ['TEST_LOYALTY_URL', createLoyaltyApp],
];

/** identity, con el envío de códigos sustituido si el test los necesita leer. */
async function createIdentity(otpSender?: OtpSender): Promise<INestApplication> {
  let builder = Test.createTestingModule({ imports: [IdentityModule] });
  if (otpSender) builder = builder.overrideProvider(OTP_SENDER).useValue(otpSender);
  const app = (await builder.compile()).createNestApplication({ logger: false });
  configureIdentityApp(app);
  return app;
}

/**
 * Levanta en este proceso los servicios que ya no son parte de la API (MS F3: simuladores; MS F4:
 * audit, analytics y realtime; MS F5: identity y merchant-venues; MS F6: loyalty), en los puertos que reservó setup-ports.ts. Llamar
 * en el beforeAll, antes de crear la app de la API. `otpSender`: recibe los códigos del comensal.
 */
export async function startServices(opts: { otpSender?: OtpSender } = {}): Promise<{
  identity: INestApplication;
  venues: INestApplication;
  close: () => Promise<void>;
}> {
  const identityApp = await createIdentity(opts.otpSender);
  await identityApp.listen(new URL(process.env.TEST_IDENTITY_URL!).port);
  const venuesApp = await createVenuesApp({ logger: false });
  await venuesApp.listen(new URL(process.env.TEST_VENUES_URL!).port);
  const apps: INestApplication[] = [identityApp, venuesApp];
  for (const [urlVar, create] of FACTORIES) {
    const app = await create({ logger: false });
    await app.listen(new URL(process.env[urlVar]!).port);
    apps.push(app);
  }
  return {
    identity: identityApp,
    venues: venuesApp,
    close: async () => void (await Promise.all(apps.map((a) => a.close()))),
  };
}

/**
 * Emite el QR estático de una mesa con el QrService de merchant-venues, dentro de la transacción del
 * test: es la misma base de datos, aunque el tipo de la transacción sea el del esquema de la API.
 */
export function issueTableQr(
  services: { venues: INestApplication },
  tx: object,
  input: { locationId: string; tableId: string },
) {
  return services.venues
    .get(QrService)
    .issueTableQr(tx as Parameters<QrService['issueTableQr']>[0], input);
}
