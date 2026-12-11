import { loadPaymentsEnv } from '@comercechat/table-payments';

/**
 * Conexión del administrador de Postgres (`DATABASE_URL` de .env.local). Solo la usan estas
 * herramientas de desarrollo: los servicios se conectan con su propio rol (`<SERVICIO>_DATABASE_URL`,
 * MIGRACION §3.4) y no la conocen.
 */
export function adminDatabaseUrl(): string {
  // Carga .env.local en process.env (y comprueba que la configuración es válida).
  loadPaymentsEnv();
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('Falta DATABASE_URL en .env.local (pnpm poc:keys)');
  return url;
}
