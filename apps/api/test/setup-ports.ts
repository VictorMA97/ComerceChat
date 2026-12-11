// Se ejecuta antes de cada fichero de tests de integración (vitest setupFiles). Desde MS F3 los
// simuladores, desde F4 audit, analytics y realtime, y desde F5 identity y merchant-venues, son servicios aparte: cada fichero levanta en
// su proceso la API y esos servicios, que se llaman por HTTP como en `pnpm dev`. Va aquí, y no en un beforeAll, porque la
// configuración de la API se lee (y se cachea) al cargar algunos ficheros de tests.
//
// Puertos fijos por worker de Vitest (VITEST_POOL_ID es distinto en cada fichero que corre a la
// vez): reservar puertos libres y soltarlos dejaba una carrera entre ficheros en paralelo.
const worker = Number(process.env.VITEST_POOL_ID ?? 1);
const base = 24_000 + worker * 10;
const [api, psp, pos, audit, analytics, realtime, identity, venues] = [0, 1, 2, 3, 4, 5, 6, 7].map(
  (i) => base + i,
);

process.env.TEST_API_PORT = String(api);
// Adónde entrega el PSP simulado los webhooks: la API de este fichero de tests.
process.env.API_BASE_URL = `http://localhost:${api}`;
process.env.FAKE_PSP_URL = `http://localhost:${psp}`;
process.env.FAKE_POS_URL = `http://localhost:${pos}`;
process.env.TEST_AUDIT_URL = `http://localhost:${audit}`;
process.env.TEST_ANALYTICS_URL = `http://localhost:${analytics}`;
process.env.TEST_REALTIME_URL = `http://localhost:${realtime}`;
process.env.TEST_IDENTITY_URL = `http://localhost:${identity}`;
// Todos los servicios validan las sesiones en identity (/v1/internal/sessions/*).
process.env.IDENTITY_INTERNAL_URL = process.env.TEST_IDENTITY_URL;
process.env.TEST_VENUES_URL = `http://localhost:${venues}`;
// Comercios, locales, mesas y QR estáticos (/v1/internal/venues/*).
process.env.VENUES_INTERNAL_URL = process.env.TEST_VENUES_URL;
// El simulador de caja pide a la API los QR de cobro (/v1/internal/payments/*).
process.env.API_INTERNAL_URL = `http://localhost:${api}`;
