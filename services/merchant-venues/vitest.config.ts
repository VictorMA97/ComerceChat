import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// SWC emite los metadatos de decoradores que necesita la inyección de dependencias de Nest.
export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  // Caché de módulos propia: la común de la raíz (node_modules/.vitest-cache) la vacían a la vez
  // varios paquetes cuando Turborepo los ejecuta en paralelo y falla con ENOTEMPTY.
  test: { fsModuleCachePath: 'node_modules/.vitest-cache' },
});
