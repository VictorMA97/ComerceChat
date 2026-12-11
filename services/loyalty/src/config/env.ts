import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadDotenv } from 'dotenv';
// Subruta sin Nest: main.ts carga esta configuración antes de arrancar la telemetría (ADR-027).
import { baseEnvSchema, baseProductionViolations } from '@comercechat/service-kit/config';
import { z } from 'zod';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../../../..');

/** Configuración del servicio loyalty: la común (service-kit) más su puerto. */
const envSchema = baseEnvSchema.extend({
  LOYALTY_PORT: z.coerce.number().int().positive().default(4104),
  /** Conexión con el rol del servicio (cc_loyalty), dueño solo de su esquema (MIGRACION §3.4). */
  LOYALTY_DATABASE_URL: z.string().url(),
});

export type Env = z.infer<typeof envSchema>;
export { ENV } from '@comercechat/service-kit/config';

let cached: Env | undefined;

/** Carga .env.local de la raíz del monorepo (si existe) y devuelve el entorno validado. */
export function loadEnv(): Env {
  if (!cached) {
    const file = join(repoRoot, '.env.local');
    if (existsSync(file)) loadDotenv({ path: file, quiet: true });
    const result = envSchema.safeParse(process.env);
    if (!result.success) {
      const issues = result.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
      throw new Error(`Configuración inválida del servicio loyalty:\n${issues.join('\n')}`);
    }
    if (result.data.NODE_ENV === 'production') {
      const violations = baseProductionViolations(result.data);
      if (violations.length > 0) throw new Error(violations.join('\n'));
    }
    cached = result.data;
  }
  return cached;
}
