import { defineConfig, devices } from '@playwright/test';

// Recorrido completo de la PoC en navegador (ROADMAP §2, P4) y pruebas de sistema contra el gateway
// (system/, MS F6). Usa la app local: si `pnpm dev` no está arrancado, Playwright lo arranca. ¡Ojo!
// El global setup vuelve a cargar los datos de prueba.
export default defineConfig({
  timeout: 120_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  globalSetup: './global-setup.ts',
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium', testDir: './tests', use: { ...devices['Desktop Chrome'] } },
    // Sin navegador. Va después: usa el número de demo que da de alta el recorrido completo.
    { name: 'sistema', testDir: './system', dependencies: ['chromium'] },
  ],
  webServer: {
    command: 'pnpm --dir .. dev',
    url: 'http://localhost:4000/v1/health',
    reuseExistingServer: true,
    timeout: 180_000,
    // turbo reenvía SIGINT a sus procesos hijos; con la señal por defecto quedan huérfanos.
    gracefulShutdown: { signal: 'SIGINT', timeout: 10_000 },
  },
});
