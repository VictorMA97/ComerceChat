// Genera .env.local a partir de .env.example con secretos aleatorios.
// Si ya existe, solo añade los secretos que le falten (p. ej. los que llegan en una versión nueva) y
// aplica los cambios de valores por defecto que lo requieran (MIGRATIONS).
// Uso: pnpm poc:keys [--force]
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const target = join(root, '.env.local');
const force = process.argv.includes('--force');

const { privateKey } = generateKeyPairSync('ed25519');
const secrets = {
  JWT_SECRET: randomBytes(32).toString('base64url'),
  QR_HMAC_SECRET: randomBytes(32).toString('base64url'),
  // Clave Ed25519 en PKCS#8 DER base64url, para los QR dinámicos (P3).
  QR_SIGNING_KEY: privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64url'),
  PII_ENCRYPTION_KEY: randomBytes(32).toString('base64url'),
  FAKE_PSP_WEBHOOK_SECRET: randomBytes(32).toString('base64url'),
  PAYMENT_STATUS_SECRET: randomBytes(32).toString('base64url'),
  INTERNAL_PROXY_SECRET: randomBytes(32).toString('base64url'),
  // Llamadas entre servicios (/v1/internal/*, MS F3).
  INTERNAL_SERVICE_SECRET: randomBytes(32).toString('base64url'),
};

/**
 * Conexión de cada servicio con su propio rol (`cc_<esquema>`, MIGRACION §3.4, MS F6): la misma base
 * de datos que DATABASE_URL (la del administrador) con otro usuario y una contraseña aleatoria.
 * `pnpm db:migrate` crea los roles con estas contraseñas.
 */
const SERVICE_DATABASES = {
  IDENTITY_DATABASE_URL: 'identity',
  MERCHANT_VENUES_DATABASE_URL: 'venues',
  TABLE_PAYMENTS_DATABASE_URL: 'payments',
  LOYALTY_DATABASE_URL: 'loyalty',
  AUDIT_DATABASE_URL: 'audit',
  ANALYTICS_DATABASE_URL: 'analytics',
  FAKE_PSP_DATABASE_URL: 'fake_psp',
  FAKE_POS_DATABASE_URL: 'fake_pos',
};
const adminUrl = (() => {
  const source = existsSync(target) && !force ? target : join(root, '.env.example');
  const raw = /^DATABASE_URL=(.+)$/m.exec(readFileSync(source, 'utf8'))?.[1]?.trim();
  if (!raw) throw new Error(`Falta DATABASE_URL en ${source}`);
  return new URL(raw);
})();
for (const [key, schema] of Object.entries(SERVICE_DATABASES)) {
  const url = new URL(adminUrl);
  url.username = `cc_${schema}`;
  url.password = randomBytes(24).toString('base64url');
  secrets[key] = url.toString();
}

/**
 * Valores de un .env.local antiguo que ya no sirven. F2 (ADR-030): el gateway nginx ocupa el 4000 y
 * la API pasó al 4100. F6: la API es el servicio table-payments, en el 4103. API_BASE_URL sigue en
 * el 4000, porque se llama a través del gateway.
 */
const MIGRATIONS = [
  {
    from: /^API_PORT=\d+$/m,
    to: 'TABLE_PAYMENTS_PORT=4103',
    why: 'MS F6: la API es ahora el servicio table-payments',
  },
];

if (existsSync(target) && !force) {
  let current = readFileSync(target, 'utf8');
  for (const m of MIGRATIONS) {
    if (m.from.test(current)) {
      current = current.replace(m.from, m.to);
      writeFileSync(target, current, { mode: 0o600 });
      console.log(`.env.local: ${m.to} (${m.why}).`);
    }
  }
  const missing = Object.keys(secrets).filter(
    (key) => !new RegExp(`^${key}=.+$`, 'm').test(current),
  );
  if (missing.length === 0) {
    console.log('.env.local ya existe; no se sobrescribe (usa --force para regenerar).');
    process.exit(0);
  }
  // Una clave que esté vacía (`KEY=`) se rellena en su línea; si no está, se añade al final.
  let updated = current;
  const appended = [];
  for (const key of missing) {
    const empty = new RegExp(`^${key}=$`, 'm');
    if (empty.test(updated)) updated = updated.replace(empty, `${key}=${secrets[key]}`);
    else appended.push(`${key}=${secrets[key]}`);
  }
  writeFileSync(target, updated, { mode: 0o600 });
  if (appended.length) {
    appendFileSync(target, `${updated.endsWith('\n') ? '' : '\n'}${appended.join('\n')}\n`);
  }
  console.log(`.env.local: añadidos los secretos que faltaban (${missing.join(', ')}).`);
  process.exit(0);
}

const env = readFileSync(join(root, '.env.example'), 'utf8')
  .split('\n')
  .map((line) => {
    const key = line.split('=')[0];
    return key in secrets ? `${key}=${secrets[key]}` : line;
  })
  .join('\n');

writeFileSync(target, env, { mode: 0o600 });
console.log('.env.local generado con secretos nuevos.');
