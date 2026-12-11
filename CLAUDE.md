# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Estado del repositorio

Monorepo pnpm + Turborepo. **PoC local completa:** hitos P1–P4 (`docs/ROADMAP.md` §2). Hay servicios NestJS en `services/*`, web QR y panel (Next.js): pago simulado de una mesa entera o dividida (partes iguales, por platos, por importe), cobro con QR generado desde la caja para cada mesa (ADR-023), vista de sala, tiempo real, alta del comensal con código, puntos, cupones y analítica (ADR-024). Recorrido manual en `docs/DEMO.md`. **M0 en curso** (ROADMAP §3): hechos el registro de comercios con doble factor TOTP (ADR-025), colas en SQS (ADR-026), trazas OpenTelemetry (ADR-027), auditoría de solo inserción con registro de actividad (ADR-028) y el STRIDE del pago; falta Sentry (requiere cuenta) y la prueba de D-03. **Migración a microservicios** (hito MS, ADR-029/030, `docs/MIGRACION.md`): F0 a F6 hechas y revisadas: `apps/api` ya no existe; nueve servicios en `services/*` detrás del gateway nginx, un esquema y un rol de Postgres por servicio, eventos versionados por outbox y pruebas de sistema contra el gateway. Queda la fase final (Docker, k3d y CI con imágenes), después del resto del proyecto; su plan está en `docs/DESPLIEGUE.md` (ADR-030/031). Comentarios, documentación y textos de UI en español.

## Comandos

- Primera vez en una máquina: `pnpm install` y `pnpm poc:infra install` (requisitos en `README.md`). Para `pnpm e2e`, además `pnpm --filter @comercechat/e2e e2e:install`.
- Todo: `pnpm poc:up` (`.env.local` + infraestructura + migraciones + seed + dev). Sin Docker: la infraestructura local (Postgres + PostGIS, Redis, Mailpit, ElasticMQ, gateway nginx y, con `--observability`, Jaeger) la instala `pnpm poc:infra install` y la arranca o para `pnpm poc:infra start|stop|status`, como procesos del usuario con datos en `.data/` y herramientas en `.tools/`. La dockerización y Kubernetes quedan para el final del proyecto: no añadas Dockerfiles ni docker compose.
- `pnpm dev` · `pnpm lint` · `pnpm typecheck` · `pnpm build` · `pnpm test` (Turborepo, todo el monorepo).
- Tests: `pnpm test:unit` (sin infraestructura, cacheado; lo ejecuta el hook `pre-push` junto a `lint` y `typecheck`) y `pnpm test:integration` (Postgres, Redis y ElasticMQ de `pnpm poc:infra start`). El `pre-commit` pasa ESLint + Prettier con lint-staged.
- Un solo test: `pnpm --filter @comercechat/merchant-venues exec vitest run src/qr/qr-signature.spec.ts` (o `-t "nombre del test"`).
- Los tests de integración (`services/table-payments/test/*.e2e-spec.ts`) usan Postgres, Redis y ElasticMQ (SQS) reales de `pnpm poc:infra start`; crean sus propios datos con emails únicos. Cada fichero levanta en su proceso table-payments y los demás servicios (`startServices` de `test/simulators.ts`, puertos de `test/setup-ports.ts`), con `fakePsp()`, `fakePos()`, `audit()`, `analytics()`, `identity()`, `venues()`, `loyalty()` o `realtimeUrl()`. `routed(() => app)` reparte cada ruta entre table-payments, identity, merchant-venues y loyalty como el gateway; `startServices({ otpSender })` deja leer los códigos del comensal e `issueTableQr()` emite QR con merchant-venues. Los datos de otros esquemas se preparan y comprueban con `adminDb()` (`test/admin-db.ts`, conexión del administrador): el rol de table-payments no puede tocarlos.
- Migraciones: edita las tablas en `services/<servicio>/src/schema/*`, ejecuta `pnpm db:generate`, **revisa el SQL** en `services/<servicio>/drizzle/` (ver ADR-019: hay que corregir a mano el tipo `geography`; y una migración nunca crea esquemas ni extensiones, que el rol del servicio no puede crear) y aplica con `pnpm db:migrate`. Este crea primero los roles y los esquemas con el administrador (`tools/db/src/roles.ts`) y después migra cada servicio con su rol (`migrateSchema` de `service-kit/db`, no el migrador de drizzle, que ejecuta `CREATE SCHEMA`).
- `pnpm db:seed` borra y recrea los datos de prueba. `pnpm db:reset` borra la base de datos local entera, migra y carga el seed (hace falta una vez en las bases creadas antes de MS F6, que trajo una línea base nueva; `db:migrate` lo avisa). Seed, reset y roles están en `tools/db` (`@comercechat/db-tools`), del que no depende ningún servicio.
- `pnpm e2e`: recorrido completo en navegador (Playwright, `e2e/tests`) y, después, las pruebas de sistema de los criterios de dinero contra el gateway (`e2e/system`, sin navegador); recarga los datos y fija `WEB_QR_BASE_URL` a localhost durante la prueba. El alta de comercio tiene un límite de 5 por hora e IP: muchas ejecuciones seguidas lo agotan («Demasiadas peticiones»).
- `pnpm poc:stop`: libera los puertos 3000/3001/4101–4109 si `pnpm dev` dejó procesos huérfanos (el 4000 es del gateway nginx, que para `pnpm poc:infra stop`). No uses `pkill -f` con patrones que aparezcan en tu propio comando.
- `pnpm poc:totp`: código actual del doble factor de los OWNER del seed (secreto de prueba `JBSWY3DPEHPK3PXP`). En los tests de integración, entra al panel con `merchantLogin` de `services/table-payments/test/merchant-session.ts` (el mismo código TOTP no vale dos veces: un login por usuario y test).

## Particularidades del stack (ADR-020)

- La API es **ESM**: los imports relativos llevan extensión `.js` (`import { x } from './x.js'`). NestJS 12 es solo ESM.
- Next.js 16: `cookies()`, `headers()` y `params` son asíncronos; `middleware` se llama `proxy`. Antes de usar una API de Next, consulta `node_modules/next/dist/docs/`.
- TypeScript fijado a `~5.9` (el CLI de Nest no soporta TS 7).
- Variables de entorno: un único `.env.local` en la raíz (generado por `pnpm poc:keys`), validado con zod en el `config/env.ts` de cada servicio. Cada servicio se conecta con su propio rol de Postgres (`<SERVICIO>_DATABASE_URL`, que crea `pnpm poc:keys`); `DATABASE_URL` es la del administrador y solo la usan `tools/db` y los tests. Las apps Next lo cargan en `next.config.ts`.
- Código común de los servicios: `packages/service-kit` (`@comercechat/service-kit`): errores, colas, outbox, auditoría, Redis, idempotencia, límites, `configureApp`, `RealtimePublisher` y la configuración base (`baseEnvSchema`, que cada servicio amplía en su `config/env.ts`). Las direcciones de otros servicios no están en la base: cada servicio declara solo las que llama con `internalUrls([...])`, que valen localhost fuera de producción y en producción son obligatorias (`missingInternalUrls` en su comprobación de producción). La conexión a Postgres de cada servicio es `DatabaseModule.forRoot({ url, schema })` en su `app.module.ts`; su `db/client.ts` solo tiene el tipo `Database` (con sus tablas) y los tokens. Sin Nest, por subrutas: `/config`, `/db` (columnas, `outboxEventsTable`/`idempotencyKeysTable` por esquema, `createDatabase`, `migrateSchema` y `runServiceMigrations`, para drizzle-kit y los scripts) y `/telemetry`. Los eventos están en `packages/contracts` y la interfaz de caja en `packages/pos-connectors`. Tras cambiar un paquete, `pnpm build` (o `pnpm dev`, que los compila al arrancar). En el índice del kit, cada nombre debe llegar por un solo `export *`: con `TELEMETRY=on` el hook ESM de OpenTelemetry descarta los repetidos y el servicio no arranca (lo comprueba `index.spec.ts`).
- Errores HTTP: lanza `AppError(code, status, title)`; `ProblemFilter` lo convierte en RFC 9457.
- Asíncrono: `QueueService` es una fachada (ADR-026): `add`/`addBulk` con `{ jobId, attempts, backoffMs, delayMs }`, `registerWorker` y `schedule` para tareas periódicas. `QUEUE_DRIVER=bullmq|sqs` elige el transporte de las colas de trabajo; las de `SCHEDULED_QUEUES` van siempre en BullMQ. No uses BullMQ directamente. Los workers solo arrancan si `PROCESS_ROLE` ≠ `http`, y con `PROCESS_ROLE=worker` el servicio no abre su puerto: todos arrancan con `startService` (service-kit) desde su `server.ts`, que además vacía las trazas al apagar. Los eventos de dominio están en `packages/contracts/src/events.ts` (tipos versionados `Nombre.v1`, sus datos y quién los recibe en `SUBSCRIPTIONS`). Se escriben con `OutboxService.enqueue(tx, …)` dentro de la transacción y se consumen con `OutboxRelayService.on(consumidor, tipo, handler)`; cada contexto consumidor tiene su cola (`domain-events-<contexto>`) y los handlers deben ser idempotentes (con SQS no hay deduplicación por `jobId`). Llevan los datos que necesita el consumidor: no leas tablas de otro contexto en un handler.
- Auditoría: `AuditEmitter.record({ …, merchantId }, tx)` (service-kit): escribe `AuditRecorded.v1` en el outbox dentro de la transacción y el servicio `audit` (`services/audit`) lo inserta en `audit_logs` poco después (ADR-029). Pasa siempre `merchantId` si la acción es de un comercio, para que aparezca en su registro de actividad. `audit_logs` y `user_consents` rechazan UPDATE/DELETE en la base de datos (ADR-028).
- Telemetría: `main.ts` arranca OpenTelemetry (`@comercechat/service-kit/telemetry`) y luego importa `server.ts` de forma dinámica y llama a `startServer(env, stopTelemetry)`; no añadas imports estáticos de la app ni del índice de `@comercechat/service-kit` en `main.ts` o `config/env.ts` (usa `/config`), o dejarán de instrumentarse. Nada de tokens ni datos personales en atributos de spans (ADR-027).
- El navegador del comensal nunca llama a la API: `apps/web-qr` la consulta desde el servidor (ADR-021).
- Dividir la cuenta: toda reserva de una parte pasa por `order_allocations` con el pedido bloqueado (`TableBillService.lockOrderMirror` + `computeState` en la misma transacción). No calcules lo disponible fuera de esa transacción para decidir un cobro (ADR-022).
- Tiempo real: tras un cambio relevante llama a `RealtimePublisher.publishTable(...)` / `publish(...)` (service-kit) después del commit; el servicio `realtime` (`services/realtime`) reparte los avisos por SSE. Los navegadores escuchan con `LiveRefresh` (`@comercechat/ui/live-refresh`, SSE con caída a sondeo).

## Forma de trabajar en este repo

- Si hay dudas, pregunta: no supongas ni te inventes nada (nombres, requisitos, decisiones o resultados de pruebas).
- Una rama por tarea o fase, creada desde `master` al día, y un commit por sub-paso con mensaje en español. Haz push solo cuando te lo pidan; el PR lo abre el usuario en GitHub.
- Antes de dar algo por hecho, pasa `pnpm lint`, `pnpm typecheck`, `pnpm test:unit` y, si tocas servicios, base de datos o flujos, `pnpm test:integration` y `pnpm e2e` (con la infraestructura arrancada). Di qué has ejecutado y con qué resultado.
- Una decisión de arquitectura nueva va como ADR en `docs/DECISIONS.md`, y un cambio de comandos, puertos, variables o estructura se refleja en este fichero, en `README.md` y en el documento de `docs/` que corresponda.

ComerceChat es un producto de *pedir, pagar y volver* para restaurantes con servicio en mesa en Madrid: web QR sin instalación (ver cuenta, pedir, dividir, propina, pagar), puntos y cupones del propio comercio, y panel con CRM. **No es una superapp** (ADR-001).

## Mapa de documentos

| Documento | Para qué consultarlo |
|---|---|
| `docs/SPEC.md` | Requisitos con IDs estables: `REG-xx` (regulatorios), `FR-<ÁREA>-xx` (funcionales), `NFR-xx`; recorridos de usuario y máquinas de estado (§7) |
| `docs/ARCHITECTURE.md` | Stack, estructura del monorepo, módulos del backend, interfaces de proveedores, flujo de pago, diseño de QR, modelo de datos (§10), API |
| `docs/DECISIONS.md` | ADRs aceptados (`ADR-xxx`) y decisiones abiertas (`D-xx`) con su criterio de desbloqueo |
| `docs/ROADMAP.md` | Fases, hitos de la PoC (P1–P4) y del MVP (M0–M5) con su condición de "hecho" y criterios técnicos de salida |
| `docs/DEMO.md` | Recorrido manual de la PoC paso a paso y resolución de problemas |
| `docs/STRIDE.md` | Modelo de amenazas del flujo de pago: mitigaciones con su test y riesgos abiertos por hito |
| `docs/MIGRACION.md` | Plan de migración a microservicios (hito MS): servicios, datos, contratos, fases F0–F6, fase final (Docker y k3d) y recomendaciones DevOps |
| `docs/DESPLIEGUE.md` | Plan de la fase final: imágenes Docker, clúster k3d, manifiestos Kustomize, comandos `pnpm k8s:*`, e2e contra k3d, CI (ADR-031) y sub-pasos D1–D6 |

Convenciones de la documentación:
- Etiquetas `[HECHO]`, `[HIPÓTESIS]`, `[INCIERTO]` en afirmaciones y cifras; mantenlas al editar.
- Los documentos se enlazan entre sí por ID (`ADR-003`, `FR-PAY-05`, `D-01`) y anclas `<a id="adr-001">`. Si cambias un ID o una decisión, actualiza las referencias cruzadas en todos los documentos.
- Las decisiones nuevas se añaden como ADR con contexto, decisión, alternativas descartadas, consecuencias y estado. Una decisión que cambia otra se marca `Sustituida por ADR-XXX`, no se borra.
- `docs/` es solo documentación técnica. El análisis de negocio está en `negocio/` y no se enlaza desde `docs/`.
- Toda función nueva entra por un hito del ROADMAP, con sus requisitos en SPEC (ADR-001).

## Arquitectura prevista

TypeScript de punta a punta en un monorepo pnpm + Turborepo (ADR-008):
- `services/*`: microservicios NestJS (ADR-029, sustituye a ADR-009). Cada uno corre como proceso HTTP, worker o ambos según `PROCESS_ROLE`. `table-payments` (pago, cuenta, reparto, QR dinámico y cupones, con transacción ACID) no se parte; un esquema y un rol de Postgres por servicio; REST `/v1/internal/*` entre servicios y eventos por outbox con una cola por consumidor. Ver `docs/MIGRACION.md`.
- `apps/web-qr` (Next.js, `pay.<dominio>`): el producto principal; presupuesto estricto de rendimiento (NFR-01: < 1,5 s en 4G, JS inicial < 150 KB).
- `apps/merchant-panel` (Next.js; incluye el backoffice en `/admin`), `apps/mobile` (Expo, secundaria; aún no existe).
- Gateway nginx (`deploy/gateway/default.conf.template`, renderizada y arrancada por `pnpm poc:infra start`) en `:4000`: enruta cada ruta de `/v1` a su servicio por ruta concreta. Una ruta pública nueva hay que añadirla también ahí, o el gateway devuelve 404 (`ROUTE_NOT_FOUND`).
- `packages/shared-types` (enums y contratos de la API) y `packages/api-client` (cliente HTTP de servidor de las apps Next: todo fallo llega como `ApiError` con un problem RFC 9457 válido, con timeout; usa `lib/api.ts` de cada app, no `fetch` directo). `packages/ui`: componentes compartidos de las dos apps (hoy, `LiveRefresh`; compilado a `dist`, con `transpilePackages`). Previstos: cliente generado desde el OpenAPI de NestJS en `api-client` y `packages/config`.
- PostgreSQL 16 + PostGIS, Redis (estado de mesa, bloqueos, nonces, pub/sub), SQS, S3. Despliegue del MVP en Kubernetes local con k3d y nginx como gateway (ADR-030, sustituye a ADR-011), pero la dockerización y Kubernetes son la última fase del proyecto, después del hito MS; la nube está sin elegir (D-07). Lo DevOps más allá de eso son recomendaciones (`docs/MIGRACION.md` §9), no parte de la migración.

Reglas entre servicios: el código de un servicio (`services/<servicio>/src`) no importa de otro servicio, y un paquete de `packages/*` no importa servicios; se comunican por REST `/v1/internal/*` y eventos. `pnpm lint` lo comprueba con dependency-cruiser (`.dependency-cruiser.cjs` en la raíz, `pnpm lint:deps`, también en el `pre-push`). Solo `tools/db` y los tests pueden importar varios servicios. Cada servicio tiene su esquema de Postgres (`identity`, `venues`, `payments`, `loyalty`, `audit`, `analytics`, `fake_pos`, `fake_psp`), con su outbox y su tabla de `Idempotency-Key`, y un rol `cc_<esquema>` que solo es dueño de él: no hay claves foráneas entre esquemas y los ids de otro servicio son columnas sin referencia. Los eventos de dominio se publican con patrón **outbox** (`outbox_events` → worker → SQS).

Los proveedores externos van detrás de interfaces: `PaymentProvider` (PSP) y `PosConnector` (software de caja, con `ManualPosConnector` como modo degradado). El PSP y el software de caja concretos aún no están elegidos (D-01, D-02); no acoples código a un proveedor fuera de su adaptador.

## Invariantes que no se pueden romper

Romper estas reglas cambia el estatus regulatorio de la empresa o permite cobrar dos veces (SPEC §4, ADR-003/004/006/012/015):
- El dinero nunca pasa por cuentas de ComerceChat; solo comisión de plataforma descontada por el PSP. Sin monedero, saldo, envíos entre usuarios ni cashback en dinero.
- Los datos de tarjeta nunca tocan nuestros servidores: solo componentes alojados del PSP (PCI SAQ A).
- No se emiten tickets ni facturas; solo "Justificante de pago, no válido como factura" (VeriFactu).
- Un pago pasa a `CAPTURED` **solo** por webhook firmado del PSP, nunca por la redirección del navegador. Webhooks: firma sobre el cuerpo en bruto, deduplicación por `psp_event_id`, responder 200 y procesar en el worker.
- `Idempotency-Key` obligatoria en todo POST que cree pagos, reembolsos, canjes o campañas.
- Los puntos solo se crean desde el procesamiento de webhooks (nunca hay endpoint de cliente para añadirlos). `points_ledger_entries` es de solo-inserción: las correcciones son entradas `REVERSE`/`ADJUST`; `EARN` nace `PENDING`. Los puntos no se compran ni se canjean por dinero, y en el MVP cada programa pertenece a un único comercio.
- Canje de cupones atómico (`UPDATE … WHERE status='ACTIVE' RETURNING`, `UNIQUE(coupon_redemptions.coupon_id)`).
- El CRM del comercio solo muestra usuarios cuyo último `user_consents(SHARE_WITH_MERCHANT, merchant_id)` es `granted`. Los consentimientos son de solo-inserción y versionados.
- Si falla registrar el pago en el software de caja, se reintenta y se avisa al STAFF; el pago **no** se revierte.

Convenciones del modelo de datos: ids UUIDv7, importes en `*_cents BIGINT` + `currency`, `status` como enum de Postgres, errores de API en RFC 9457 con `code` estable, paginación por cursor, textos externalizados (ES/EN) desde el día 1.

## PoC local (primera fase de desarrollo)

El primer código es una PoC que corre entera en local (SPEC §3.3, ARCHITECTURE §16, ADR-017/018). Usa el mismo monorepo y stack que el MVP, no es desechable. Los proveedores externos se sustituyen por simuladores seleccionados por variables de entorno detrás de las mismas interfaces:
- `PAYMENT_PROVIDER=fake|stripe`
- `POS_CONNECTOR=fake|manual`
- `OTP_SENDER=console`
- `QUEUE_DRIVER=bullmq`
- `STORAGE_DRIVER=local`
- `AUTH_PROVIDER=local`

Servicios: `services/identity` (:4101), `services/merchant-venues` (:4102), `services/table-payments` (:4103) y `services/loyalty` (:4104), cada uno con su outbox en su esquema (`OutboxModule.forRoot(tabla)`); los demás validan las sesiones en identity con los proveedores `httpMerchantSessionVerifier`/`httpUserSessionVerifier` de `@comercechat/auth-client` (en table-payments, agrupados en `IdentityClientModule`) y consultan comercios, locales, mesas y QR con su propio `VenuesClient`. loyalty reclama pagos y materializa cupones en table-payments (`PaymentsClient`), y table-payments le pide los puntos del justificante (`LoyaltyClient`, que si falla muestra el justificante sin puntos). `services/realtime` (:4105), `services/audit` (:4106) y `services/analytics` (:4107); `audit` y `analytics` solo consumen eventos, con `DomainEventsConsumer` (service-kit). Los simuladores son servicios aparte: `services/fake-psp` (:4108) y `services/fake-pos` (:4109), cada uno con su esquema y sus migraciones. table-payments les llama por `/v1/internal/*` (`FakePaymentProvider`, `FakePosHttpConnector`) y no depende de ellos en ejecución: solo los tests y el seed (`tools/db`) los importan. Las rutas `/v1/internal/*` llevan `InternalAuthGuard` y se llaman con `InternalHttpClient` (service-kit). El arranque debe fallar con `NODE_ENV=production` si algún selector vale `fake` o `console`. `FakePaymentProvider` envía webhooks firmados por el mismo camino que el PSP real: no hay atajos que marquen pagos como capturados sin pasar por el webhook. Las invariantes de arriba aplican también a la PoC.
