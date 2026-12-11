import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadDotenv } from 'dotenv';
// Subruta sin Nest: main.ts carga esta configuración antes de arrancar la telemetría (ADR-027).
import {
  baseEnvSchema,
  internalUrls,
  missingInternalUrls,
  baseProductionViolations,
  secret,
  webQrBaseUrlReader,
} from '@comercechat/service-kit/config';
import { z } from 'zod';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../../../..');

// Selectores de proveedores (ARCHITECTURE §16.2). Los valores "simulados" están prohibidos en producción.
const SIMULATED_VALUES = new Set(['fake', 'console', 'local']);
// OTP_SENDER y AUTH_PROVIDER son de identity desde MS F5 (services/identity).
const PROVIDER_SELECTORS = ['PAYMENT_PROVIDER', 'POS_CONNECTOR', 'STORAGE_DRIVER'] as const;

/**
 * Servicios a los que llama por /v1/internal/* (`internalUrls`, service-kit): sesiones; comercios,
 * locales, mesas y QR; puntos del justificante.
 */
const INTERNAL_URLS = [
  'IDENTITY_INTERNAL_URL',
  'VENUES_INTERNAL_URL',
  'LOYALTY_INTERNAL_URL',
] as const;

/** Configuración de table-payments: la común a todos los servicios (`baseEnvSchema`, service-kit) más la suya. */
const envSchema = baseEnvSchema.extend({
  ...internalUrls(INTERNAL_URLS),
  /** Puerto HTTP del servicio. Se le llama a través del gateway (:4000, ADR-030). */
  TABLE_PAYMENTS_PORT: z.coerce.number().int().positive().default(4103),
  /** Conexión con el rol del servicio (cc_payments), dueño solo de su esquema (MIGRACION §3.4). */
  TABLE_PAYMENTS_DATABASE_URL: z.string().url(),
  /** URL pública de la API (el gateway): la usan los webhooks del PSP simulado. */
  API_BASE_URL: z.string().url().default('http://localhost:4000'),
  /** Simuladores como servicios aparte (MS F3): sus rutas /v1/internal/*. */
  FAKE_PSP_URL: z.string().url().default('http://localhost:4108'),
  FAKE_POS_URL: z.string().url().default('http://localhost:4109'),
  WEB_QR_BASE_URL: z.string().url(),
  MERCHANT_PANEL_BASE_URL: z.string().url(),
  PAYMENT_PROVIDER: z.enum(['fake', 'stripe']).default('fake'),
  POS_CONNECTOR: z.enum(['fake', 'manual']).default('fake'),
  STORAGE_DRIVER: z.enum(['local']).default('local'),
  /** Clave Ed25519 (PKCS#8 DER, base64url) para firmar los QR dinámicos. */
  QR_SIGNING_KEY: z.string().min(40, 'falta QR_SIGNING_KEY (ejecuta pnpm poc:keys)'),
  FAKE_PSP_WEBHOOK_SECRET: secret,
  /** HMAC del token de estado de un pago (ADR-021). Distinto de JWT_SECRET: una clave, un uso. */
  PAYMENT_STATUS_SECRET: secret,
  // Comisión de plataforma (FR-PAY-10). Valores provisionales hasta cerrar D-05.
  PLATFORM_FEE_BPS: z.coerce.number().int().min(0).max(1000).default(50),
  PLATFORM_FEE_FIXED_CENTS: z.coerce.number().int().min(0).default(0),
  /** Importe máximo por pago sin cuenta de usuario (FR-PAY-09). */
  GUEST_MAX_PAYMENT_CENTS: z.coerce.number().int().positive().default(30_000),
  PAYMENT_SESSION_TTL_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .default(15 * 60),
  /** Vida de un QR dinámico de mostrador (FR-QR-03: 5 min, configurable a 10). */
  DYNAMIC_QR_TTL_SECONDS: z.coerce
    .number()
    .int()
    .min(60)
    .max(600)
    .default(5 * 60),
});

export type Env = z.infer<typeof envSchema>;

/** Reglas que solo aplican en producción. Devuelve un mensaje por cada una que se incumple. */
export function productionViolations(
  env: Pick<
    Env,
    (typeof PROVIDER_SELECTORS)[number] | 'RATE_LIMITS' | 'QUEUE_DRIVER' | 'SQS_CREATE_QUEUES'
  >,
): string[] {
  const out: string[] = baseProductionViolations(env);
  const simulated = PROVIDER_SELECTORS.filter((key) => SIMULATED_VALUES.has(env[key]));
  if (simulated.length > 0) {
    out.push(
      `Proveedores simulados no permitidos en producción: ${simulated
        .map((k) => `${k}=${env[k]}`)
        .join(', ')} (ADR-018)`,
    );
  }
  return out;
}

/** Valida el entorno. Lanza un error si falta algo o si hay simuladores activos en producción. */
export function parseEnv(source: NodeJS.ProcessEnv): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Configuración inválida:\n${issues}`);
  }
  const env = result.data;
  if (env.NODE_ENV === 'production') {
    const violations = [
      ...productionViolations(env),
      ...missingInternalUrls(INTERNAL_URLS, source),
    ];
    if (violations.length > 0) throw new Error(violations.join('\n'));
  }
  return env;
}

const envLocalFile = join(repoRoot, '.env.local');
let cached: Env | undefined;

/** Carga .env.local de la raíz del monorepo (si existe) y devuelve el entorno validado. */
export function loadEnv(): Env {
  if (!cached) {
    if (existsSync(envLocalFile)) loadDotenv({ path: envLocalFile, quiet: true });
    cached = parseEnv(process.env);
  }
  return cached;
}

/** URL pública de la web QR, releída de .env.local fuera de producción (service-kit). */
export const webQrBaseUrl: (env: Env) => string = webQrBaseUrlReader(envLocalFile);

// El mismo token que inyectan los módulos de @comercechat/service-kit.
export { ENV } from '@comercechat/service-kit/config';
