import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // SWC emite los metadatos de decoradores que necesita la inyección de dependencias de Nest.
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    // Caché de módulos propia: la común de la raíz (node_modules/.vitest-cache) la vacían a la vez
    // varios paquetes cuando Turborepo los ejecuta en paralelo y falla con ENOTEMPTY.
    fsModuleCachePath: 'node_modules/.vitest-cache',
    testTimeout: 20_000,
    hookTimeout: 30_000,
    // Los tests arrancan workers BullMQ: con un prefijo propio no compiten con los de `pnpm dev`.
    // Los E2E hacen muchas peticiones desde la misma IP: los límites se prueban en security.e2e-spec.
    env: { QUEUE_PREFIX: `cc-test-${process.pid}`, RATE_LIMITS: 'off' },
    projects: [
      // Sin dependencias externas: se ejecutan en el pre-push y Turbo los cachea.
      { extends: true, test: { name: 'unit', include: ['src/**/*.spec.ts'] } },
      // Postgres y Redis reales de .env.local (requieren Docker).
      {
        extends: true,
        test: {
          name: 'integration',
          include: ['test/**/*.e2e-spec.ts'],
          setupFiles: ['test/setup-ports.ts', 'test/setup-admin-db.ts'],
        },
      },
    ],
  },
});
