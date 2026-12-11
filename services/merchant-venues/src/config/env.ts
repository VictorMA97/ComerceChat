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
const envLocalFile = join(repoRoot, '.env.local');

/**
 * Servicios a los que llama por /v1/internal/* (`internalUrls`, service-kit): sesiones y usuarios
 * del comercio.
 */
const INTERNAL_URLS = ['IDENTITY_INTERNAL_URL'] as const;

/** Configuración del servicio merchant-venues: la común (service-kit) más la suya. */
const envSchema = baseEnvSchema.extend({
  ...internalUrls(INTERNAL_URLS),
  MERCHANT_VENUES_PORT: z.coerce.number().int().positive().default(4102),
  /** Conexión con el rol del servicio (cc_venues), dueño solo de su esquema (MIGRACION §3.4). */
  MERCHANT_VENUES_DATABASE_URL: z.string().url(),
  /** Simulador de caja (MS F3): enlaza las mesas nuevas con las suyas (`linkNewTables`). */
  FAKE_POS_URL: z.string().url().default('http://localhost:4109'),
  WEB_QR_BASE_URL: z.string().url(),
  /** Solo decide si se permite el alta simulada ante el PSP (sustituye a FR-MER-02 en la PoC). */
  PAYMENT_PROVIDER: z.enum(['fake', 'stripe']).default('fake'),
  POS_CONNECTOR: z.enum(['fake', 'manual']).default('fake'),
  QR_HMAC_SECRET: secret,
});

export type Env = z.infer<typeof envSchema>;
export { ENV } from '@comercechat/service-kit/config';

/** URL pública de la web QR, releída de .env.local fuera de producción (service-kit). */
export const webQrBaseUrl: (env: Env) => string = webQrBaseUrlReader(envLocalFile);

/** Reglas de producción: las comunes y los selectores simulados (ADR-018). */
export function productionViolations(env: Env): string[] {
  const out = baseProductionViolations(env);
  const simulated = (['PAYMENT_PROVIDER', 'POS_CONNECTOR'] as const).filter(
    (k) => env[k] === 'fake',
  );
  if (simulated.length > 0) {
    out.push(
      `Proveedores simulados no permitidos en producción: ${simulated
        .map((k) => `${k}=${env[k]}`)
        .join(', ')} (ADR-018)`,
    );
  }
  return out;
}

let cached: Env | undefined;

/** Carga .env.local de la raíz del monorepo (si existe) y devuelve el entorno validado. */
export function loadEnv(): Env {
  if (!cached) {
    if (existsSync(envLocalFile)) loadDotenv({ path: envLocalFile, quiet: true });
    const result = envSchema.safeParse(process.env);
    if (!result.success) {
      const issues = result.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
      throw new Error(`Configuración inválida del servicio merchant-venues:\n${issues.join('\n')}`);
    }
    if (result.data.NODE_ENV === 'production') {
      const violations = [
        ...productionViolations(result.data),
        ...missingInternalUrls(INTERNAL_URLS, process.env),
      ];
      if (violations.length > 0) throw new Error(violations.join('\n'));
    }
    cached = result.data;
  }
  return cached;
}
