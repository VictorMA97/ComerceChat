import { readFileSync } from 'node:fs';
import { z } from 'zod';

/** Secreto de al menos 32 caracteres (los genera `pnpm poc:keys`). */
export const secret = z
  .string()
  .min(32, 'debe tener al menos 32 caracteres (ejecuta pnpm poc:keys)');

/**
 * Configuración que necesita cualquier servicio (ADR-029): base de datos, Redis, colas, telemetría y
 * límites de peticiones. Cada servicio la amplía con `baseEnvSchema.extend({...})` y la valida al
 * arrancar; los módulos de este paquete la reciben con el token `ENV`.
 */
export const baseEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  REDIS_URL: z.string().url(),
  /** all = HTTP + workers en el mismo proceso (PoC); http / worker para separarlos (ARCHITECTURE §2). */
  PROCESS_ROLE: z.enum(['all', 'http', 'worker']).default('all'),
  /** Prefijo de las colas en Redis: permite que los tests no compartan colas con `pnpm dev`. */
  QUEUE_PREFIX: z.string().min(1).default('cc'),
  /** Colas de trabajo: BullMQ sobre Redis (PoC) o SQS (MVP). Las tareas periódicas siguen en BullMQ. */
  QUEUE_DRIVER: z.enum(['bullmq', 'sqs']).default('bullmq'),
  AWS_REGION: z.string().min(1).default('eu-south-2'),
  /** Endpoint de SQS compatible en local (ElasticMQ: http://localhost:9324). Vacío = AWS. */
  SQS_ENDPOINT: z.string().url().optional(),
  /** Crea las colas y sus DLQ si faltan. Solo local: en la nube las crea la infraestructura. */
  SQS_CREATE_QUEUES: z.enum(['on', 'off']).default('off'),
  /** Espera máxima de cada ReceiveMessage (long polling, 0–20 s). */
  SQS_WAIT_SECONDS: z.coerce.number().int().min(0).max(20).default(20),
  TELEMETRY: z.enum(['on', 'off']).default('off'),
  /** Límites de peticiones por IP. `off` solo para los tests E2E; prohibido en producción. */
  RATE_LIMITS: z.enum(['on', 'off']).default('on'),
  /**
   * Lo envían las apps Next (que son quienes llaman a la API, ADR-021) junto con la IP del cliente:
   * sin él, la API solo vería la IP del servidor de Next y los límites por IP no servirían.
   */
  INTERNAL_PROXY_SECRET: secret,
  /** Secreto de las llamadas entre servicios (`/v1/internal/*`, MIGRACION §3.3). Distinto del anterior. */
  INTERNAL_SERVICE_SECRET: secret,
});

export type Env = z.infer<typeof baseEnvSchema>;

/** Dirección de cada servicio para `/v1/internal/*` (MIGRACION §3.3) y su valor fuera de producción. */
const INTERNAL_URL_DEFAULTS = {
  /** identity: validación de sesiones (`/v1/internal/sessions/*`) y usuarios del comercio. */
  IDENTITY_INTERNAL_URL: 'http://localhost:4101',
  /** merchant-venues: comercios, locales, mesas y QR estáticos (`/v1/internal/venues/*`). */
  VENUES_INTERNAL_URL: 'http://localhost:4102',
  /** table-payments: reclamar pagos, cupones y QR de cobro (`/v1/internal/payments/*`, `coupons`). */
  PAYMENTS_INTERNAL_URL: 'http://localhost:4103',
  /** loyalty: puntos del justificante (`/v1/internal/loyalty/*`). */
  LOYALTY_INTERNAL_URL: 'http://localhost:4104',
} as const;

export type InternalUrlName = keyof typeof INTERNAL_URL_DEFAULTS;

/**
 * Campos de configuración con las direcciones de los servicios a los que llama uno: cada servicio
 * declara solo las que usa (`baseEnvSchema.extend({ ...internalUrls(INTERNAL_URLS), … })`), para que su
 * configuración diga de quién depende. Fuera de producción valen localhost; en producción son
 * obligatorias (`missingInternalUrls`).
 */
export function internalUrls<const N extends InternalUrlName>(
  names: readonly N[],
): { [K in N]: z.ZodDefault<z.ZodString> } {
  return Object.fromEntries(
    names.map((n) => [n, z.string().url().default(INTERNAL_URL_DEFAULTS[n])]),
  ) as { [K in N]: z.ZodDefault<z.ZodString> };
}

/**
 * Regla de producción: las direcciones internas que no vienen en el entorno. Se comprueba sobre el
 * entorno sin validar (`source`), porque tras validarlo ya tienen el valor de localhost, que en
 * producción apuntaría al propio contenedor. Devuelve un mensaje, o ninguno si están todas.
 */
export function missingInternalUrls(
  names: readonly InternalUrlName[],
  source: Readonly<Record<string, string | undefined>>,
): string[] {
  const missing = names.filter((n) => !source[n]?.trim());
  return missing.length === 0
    ? []
    : [
        `Faltan las direcciones de otros servicios: ${missing.join(', ')}. En producción son ` +
          'obligatorias (fuera de producción valen localhost)',
      ];
}

/** Reglas de producción comunes a todos los servicios. Un mensaje por cada una que se incumple. */
export function baseProductionViolations(
  env: Pick<Env, 'RATE_LIMITS' | 'QUEUE_DRIVER' | 'SQS_CREATE_QUEUES'>,
): string[] {
  const out: string[] = [];
  if (env.RATE_LIMITS === 'off') out.push('RATE_LIMITS=off no está permitido en producción');
  if (env.QUEUE_DRIVER !== 'sqs') {
    out.push('En producción las colas van en SQS (QUEUE_DRIVER=sqs, ADR-026)');
  }
  if (env.SQS_CREATE_QUEUES === 'on') {
    out.push(
      'SQS_CREATE_QUEUES=on no está permitido en producción: las colas las crea la infraestructura',
    );
  }
  return out;
}

const WEB_QR_REFRESH_MS = 2_000;

/**
 * URL pública de la web QR. Fuera de producción se relee de `envLocalFile` (como mucho cada 2 s)
 * para que `pnpm poc:tunnel`, cuya URL cambia si el túnel se reinicia, no obligue a reiniciar los
 * servicios. No se usa el mtime: dos escrituras seguidas pueden compartirlo por la resolución del reloj.
 */
export function webQrBaseUrlReader(
  envLocalFile: string,
): (env: { NODE_ENV: string; WEB_QR_BASE_URL: string }) => string {
  let cached: { readAt: number; url: string } | undefined;
  return (env) => {
    if (env.NODE_ENV === 'production') return env.WEB_QR_BASE_URL;
    const now = Date.now();
    if (!cached || now - cached.readAt > WEB_QR_REFRESH_MS) {
      let url: string | undefined;
      try {
        url = /^WEB_QR_BASE_URL=(.+)$/m.exec(readFileSync(envLocalFile, 'utf8'))?.[1]?.trim();
      } catch {
        // Sin .env.local: se usa el valor del arranque.
      }
      cached = { readAt: now, url: url && URL.canParse(url) ? url : env.WEB_QR_BASE_URL };
    }
    return cached.url;
  };
}

/** Token de inyección de la configuración validada del servicio. */
export const ENV = Symbol('ENV');
