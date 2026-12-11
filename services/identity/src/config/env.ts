import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadDotenv } from 'dotenv';
// Subruta sin Nest: main.ts carga esta configuración antes de arrancar la telemetría (ADR-027).
import { baseEnvSchema, baseProductionViolations, secret } from '@comercechat/service-kit/config';
import { z } from 'zod';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../../../..');

/** Configuración del servicio identity: la común (service-kit) más la suya. */
const envSchema = baseEnvSchema.extend({
  IDENTITY_PORT: z.coerce.number().int().positive().default(4101),
  /** merchant-venues (/v1/internal/venues/*): nombres de los comercios de los consentimientos. */
  VENUES_INTERNAL_URL: z.string().url().default('http://localhost:4100'),
  SMTP_URL: z.string().url().default('smtp://localhost:1025'),
  OTP_SENDER: z.enum(['console']).default('console'),
  AUTH_PROVIDER: z.enum(['local']).default('local'),
  JWT_SECRET: secret,
  /** Sesión del comensal en la web QR (PoC: 30 días, sin token de renovación). */
  JWT_USER_TTL_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .default(30 * 24 * 60 * 60),
  JWT_MERCHANT_TTL_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .default(8 * 60 * 60),
  PII_ENCRYPTION_KEY: secret,
});

export type Env = z.infer<typeof envSchema>;
export { ENV } from '@comercechat/service-kit/config';

/** Reglas de producción: las comunes y los selectores simulados (ADR-018). */
export function productionViolations(env: Env): string[] {
  const out = baseProductionViolations(env);
  const simulated = (['OTP_SENDER', 'AUTH_PROVIDER'] as const).filter((k) =>
    ['console', 'local'].includes(env[k]),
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
    const file = join(repoRoot, '.env.local');
    if (existsSync(file)) loadDotenv({ path: file, quiet: true });
    const result = envSchema.safeParse(process.env);
    if (!result.success) {
      const issues = result.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
      throw new Error(`Configuración inválida del servicio identity:\n${issues.join('\n')}`);
    }
    if (result.data.NODE_ENV === 'production') {
      const violations = productionViolations(result.data);
      if (violations.length > 0) throw new Error(violations.join('\n'));
    }
    cached = result.data;
  }
  return cached;
}
