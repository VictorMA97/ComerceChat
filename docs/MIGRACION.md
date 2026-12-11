# MIGRACIÓN: del monolito modular a microservicios

> **Estado:** v0.8 (11-dic-2026). Aprobado; decisiones en [ADR-029](DECISIONS.md#adr-029) y [ADR-030](DECISIONS.md#adr-030). **F0 a F6 hechas** (F6 revisada el 11-dic-2026): el hito MS ha terminado y `apps/api` ya no existe. Queda la fase final (Docker y k3d), al final del proyecto.
> **Documentos relacionados:** [ARCHITECTURE.md](ARCHITECTURE.md) · [DECISIONS.md](DECISIONS.md) · [ROADMAP.md](ROADMAP.md) · [STRIDE.md](STRIDE.md)
>
> Las afirmaciones sobre el código actual llevan `[HECHO]` (comprobadas en el repositorio a fecha de este documento). Las estimaciones y elecciones de diseño de este plan, `[HIPÓTESIS]`.

---

## 1. Contexto y decisiones de partida

[ADR-009](DECISIONS.md#adr-009) eligió un monolito modular y descartó los microservicios por el coste operativo con un equipo pequeño. Esta migración la sustituye por otro motivo: **el proyecto es un portfolio** y se quiere una base de microservicios sobre la que hacer experimentos de DevOps.

Decisiones tomadas con el propietario del proyecto (12-nov-2026):

| # | Decisión |
|---|---|
| 1 | Motivo: portfolio y base para experimentos DevOps. **Este plan no incluye trabajo DevOps** (CI/CD, Terraform, GitOps, malla de servicios…): solo lo mínimo para desplegar, y el resto como recomendaciones ([§9](#recomendaciones-devops)) |
| 2 | Se mantiene el **monorepo** pnpm + Turborepo, con servicios que se construyen y despliegan por separado |
| 3 | **`table-payments`** es un único servicio con transacción ACID: pago, cuenta de la mesa, reparto, QR dinámico y ciclo de vida del cupón. No hay sagas en el camino del dinero |
| 4 | **Un clúster PostgreSQL**: una base de datos, un esquema y un rol por servicio |
| 5 | Comunicación síncrona **REST/JSON** (como hoy) y asíncrona con eventos por cola (outbox) |
| 6 | Objetivo de despliegue: **Kubernetes local con k3d** (además de `pnpm dev`). *Revisado el 13-nov-2026: la dockerización y el paso a k3d son la última fase del proyecto, fuera de este hito ([fase final](#fase-final)); mientras tanto no hay Docker y la infraestructura local la arranca `pnpm poc:infra`* |
| 7 | Se hace **antes de M1** y el trabajo funcional se para mientras dura |
| 8 | Primero se aprueba el plan y después se ejecuta |
| 9 | El **gateway es nginx** (configuración declarativa, sin código propio) |
| 10 | **El MVP se despliega en Kubernetes local (k3d)**, no en ECS Fargate. [ADR-011](DECISIONS.md#adr-011) se sustituye entera por ADR-030; el proveedor de nube, la región y el CDN/WAF pasan a la decisión abierta [D-07](DECISIONS.md#d-07). Desplegar en la nube pasa a ser una recomendación ([§9](#recomendaciones-devops)) |

**Restricciones que no cambian** (CLAUDE.md, SPEC §4): todas las invariantes de dinero, puntos, cupones, consentimientos y auditoría; ESM con extensión `.js`; el navegador no llama nunca a la API (ADR-021); errores RFC 9457; textos y comentarios en español.

## 2. Diagnóstico del código actual

### 2.1 Tamaño y forma `[HECHO]`

- `apps/api`: NestJS 12, unas 9.400 líneas sin tests, 17 módulos, 30 tablas en el esquema `public` y 6 migraciones (`0000`–`0005`).
- Las apps Next (`web-qr`, `merchant-panel`) hacen de BFF y llaman a la API con un único `API_BASE_URL`, mediante `packages/api-client`.
- Hay un proceso con `PROCESS_ROLE=all|http|worker`; workers BullMQ/SQS y el relé del outbox corren en el mismo código.

### 2.2 Lo que ya ayuda `[HECHO]`

- Outbox (`outbox_events`), relé y procesadores idempotentes; `QueueService` con transportes BullMQ y SQS (ADR-026).
- `PaymentProvider` y `PosConnector` como interfaces, con simuladores.
- OpenTelemetry con HTTP, Postgres, Redis y colas (ADR-027).
- Tests E2E de la API contra Postgres, Redis y ElasticMQ reales, y un E2E de Playwright.

### 2.3 Lo que hay que resolver `[HECHO]`

1. **Accesos cruzados a tablas** (la regla de ARCHITECTURE §5 no se cumple):
   - `payments` → `coupons`, `qr_codes`, `points_ledger_entries`, `orders`, `tables`, `merchants`, `users`.
   - `tables` → `payments` (suma de lo cobrado sin registrar, `tables/table-bill.service.ts:176`), `coupons`.
   - `loyalty` → `payments` (bloqueo y `UPDATE payments SET user_id` al reclamar puntos, `loyalty/loyalty.service.ts:137`), `merchants`.
   - `analytics` → `payments`. `qr` → `payments`, `merchants`. `pos` → `payments`, `tables`, `merchant_locations`.
   - No existe la verificación de dependencias en CI que prevé ADR-009.
2. **Claves foráneas entre dominios**:
   - `coupons.reserved_payment_id`, `coupon_redemptions.payment_id` y `points_ledger_entries.payment_id` → `payments`.
   - `payments` → `orders`, `tables`, `qr_codes`, `users`, `merchants`, `merchant_locations`.
   - `loyalty_*`, `user_consents` → `merchants`, `users`. `qr_codes.created_by` → `merchant_users`.
3. **Dos transacciones que sostienen las invariantes de dinero**:
   - Crear la sesión de pago (`payments/payments.service.ts:139` y `:198`): pedido espejo bloqueado, asignaciones, reserva del cupón y bloqueo del QR dinámico.
   - Capturar (`payments/payment-events.service.ts:104`): pago `CAPTURED`, asignaciones `PAID`, canje del cupón, QR `CONSUMED`, `transactions`, auditoría y outbox.
   → Las dos quedan enteras dentro de `table-payments` (decisión 3).
4. **La sesión del comercio se valida contra la BD** en cada petición (`auth/auth.service.ts:129`): rol, estado y doble factor se leen de `merchant_users`. La del comensal comprueba `users.status` (`users/user-auth.ts`). Los JWT son HS256 con un `JWT_SECRET` compartido.
5. **Auditoría dentro de la transacción** (`AuditService.record(…, tx)`) desde `auth`, `merchants`, `venues`, `qr`, `payments` y `loyalty`.
6. **Un solo destino de eventos**: el relé publica todo en la cola `domain-events` y los manejadores se registran en el mismo proceso (`OutboxRelayService.on`). Eventos actuales: `PaymentCaptured` (lo consumen `loyalty` y `pos-sync`) y `QrRevoked`. El payload de `PaymentCaptured` solo lleva `paymentId`, y los consumidores leen `payments` directamente.
7. **Prefijos de ruta compartidos entre módulos**: `qr/*` lo sirven `qr` y `tables`; `merchant/*` lo sirven `merchants`, `tables`, `qr`… El enrutado del gateway tiene que ser por ruta concreta, no por prefijo de módulo.
8. **El seed** (`db/seed.ts`) escribe en todas las tablas a la vez.
9. **Hallazgo previo, ajeno a la migración:** `POST /me/rewards/:id/redeem` (un canje) no exigía `Idempotency-Key`, contra la invariante de CLAUDE.md. Se corrige aparte, fuera del hito MS: `IdempotencyService` pasa a `common/` y lo usan `payments` y `loyalty` (ARCHITECTURE §11). Al separar servicios, `loyalty` necesitará su propia tabla `idempotency_keys` en su esquema.

<a id="arquitectura-objetivo"></a>
## 3. Arquitectura objetivo

```
 navegador ─► web-qr (BFF) ──┐                         ┌─► identity          (esquema identity)
 navegador ─► merchant-panel ┤                         ├─► merchant-venues   (esquema venues)
                (BFF)        └─► nginx :4000 ──────────┼─► table-payments    (esquema payments)
 PSP / simulador ─ webhooks ─►   (REST /v1, sin CORS)  ├─► loyalty           (esquema loyalty)
                                                       ├─► realtime (SSE)    (sin tablas)
                                                       ├─► audit             (esquema audit)
                                                       ├─► analytics         (esquema analytics)
                                                       ├─► fake-psp          (esquema fake_psp)   ← simulador
                                                       └─► fake-pos          (esquema fake_pos)   ← simulador

 Entre servicios: REST /v1/internal/* (no enrutado por el gateway; InternalAuthGuard) · eventos: outbox de cada servicio → cola por consumidor
 Compartido: PostgreSQL 16 + PostGIS (un clúster, un esquema y un rol por servicio) · Redis (prefijo por servicio) · SQS/BullMQ
```

<a id="servicios"></a>
### 3.1 Servicios y lo que poseen `[HIPÓTESIS]`

| Servicio | Origen en `apps/api` | Tablas (esquema propio) | Rutas públicas `/v1` |
|---|---|---|---|
| **gateway** (nginx) | nuevo: `deploy/gateway/default.conf.template` | — | todas: enruta por ruta concreta (`location` exactas o con regex, por los prefijos compartidos de [§2.3](#23-lo-que-hay-que-resolver-hecho)), deja pasar sin tocar las cabeceras de IP que reenvían los BFF (ADR-021) y `traceparent`, y no expone `/internal/*` |
| **identity** | `auth`, `users` (OTP, sesión, consentimientos), `token-revocation` | `merchant_users`, `merchant_user_recovery_codes`, `users`, `user_consents` | `merchant/auth/*` (login, MFA, logout), `auth/otp/*`, `auth/logout`, `me`, `me/consents` |
| **merchant-venues** | `merchants`, `venues`, `qr` (estáticos) | `merchants`, `merchant_locations`, `tables`, `qr_codes` (solo estáticos), `pos_integrations` cuando exista | `merchant/auth/register`, `merchant/me`, `merchant/psp/onboarding/simulate`, `merchant/locations/*`, `merchant/tables/:id/qr/regenerate`, `qr/:code` |
| **table-payments** | `payments`, `tables` (cuenta, sala), QR dinámico, `pos-sync`, cupones (reserva, canje, listado) | `orders`, `order_items`, `order_allocations`, `payments`, `transactions`, `psp_webhook_events`, `idempotency_keys`, `payment_qr_codes` (QR dinámicos), `coupons` (estado: reserva y canje), `coupon_redemptions` | `qr/:code/bill`, `payment-sessions`, `payments/*`, `webhooks/psp/:provider`, `merchant/tables/:id/payment-qr`, `merchant/dynamic-qr/*`, `qr/dynamic/*`, `merchant/floor`, `me/coupons` |
| **loyalty** | `loyalty` (programas, puntos, recompensas, promociones) | `loyalty_programs`, `loyalty_rewards`, `loyalty_accounts`, `points_ledger_entries`, `promotions`, `coupon_issuances` (emisión de cupones), `idempotency_keys` | `me/loyalty`, `me/rewards/:id/redeem`, `me/claim`, `merchant/promotions/*` |
| **realtime** | `realtime` + rutas `@Sse` de `tables` | — (Redis pub/sub) | `qr/:code/events`, `merchant/events` |
| **audit** | `audit` + `merchants/audit.controller` | `audit_logs` (con los triggers de ADR-028) | `merchant/audit` |
| **analytics** | `analytics` | modelo de lectura `payment_facts` alimentado por eventos | `merchant/analytics/*` |
| **fake-psp** | `payments/fake-psp` | `fake_psp_sessions` | `fake-psp/sessions/*` |
| **fake-pos** | `pos/fake-pos.*` | `fake_pos_*` | `merchant/fake-pos/*` |

Notas de diseño:
- **Cupones en `table-payments`.** Es consecuencia de la decisión 3: la reserva y el canje tienen que ir en la misma transacción que el pago (FR-CPN-06, `UNIQUE(coupon_redemptions.coupon_id)`). `loyalty` decide *cuándo* se emite un cupón (recompensa, «Vuelve y te invitamos») y lo pide a `table-payments` por `POST /internal/coupons`, idempotente por una clave de origen (`source_ref`). Las promociones y sus reglas siguen en `loyalty`, que recibe `CouponRedeemed` para sus contadores.
- **QR dinámicos separados de los estáticos.** `qr_codes` se parte por tipo: los estáticos (`STATIC_*`) en `merchant-venues` y los dinámicos (`DYNAMIC_AMOUNT`) en `payment_qr_codes` de `table-payments`, porque la captura los bloquea y consume en su transacción.
- **Simuladores como sistemas externos.** `FakePaymentProvider` y `FakePosConnector` pasan a ser clientes HTTP de `fake-psp` y `fake-pos`, igual que lo serán los adaptadores reales. Esto cumple también ARCHITECTURE §16.7 (tablas `fake_*` fuera de producción): en producción, sencillamente, esos servicios no se despliegan.
- **`PosConnector` como librería** (`packages/pos-connectors`), usada por `table-payments` (leer la cuenta, registrar el pago) y `merchant-venues` (`linkNewTables`). No se crea un servicio de integración con la caja hasta que D-02 lo justifique.
- **`realtime`** solo sirve SSE. Cualquier servicio publica en Redis con `RealtimePublisher` (en `service-kit`), y `realtime` resuelve el `code` del QR y la sesión del comercio llamando a `merchant-venues` e `identity`.

### 3.2 Paquetes compartidos `[HIPÓTESIS]`

| Paquete | Contenido (extraído de `apps/api/src`) |
|---|---|
| `packages/service-kit` | arranque (telemetría antes de importar la app, ADR-027), `configureApp` (prefijo, helmet, `ProblemFilter`, validación), `AppError`, base de configuración zod con `productionViolations`, cliente Drizzle por esquema, Redis con prefijo, `QueueService` + transportes, `OutboxService` + relé con tabla de enrutado, throttling, `client-ip`, `ids`, `pii`, `safe-error`, `IdempotencyService` (cada servicio con su tabla), health, `InternalAuthGuard`, cliente HTTP interno (timeout + problem RFC 9457), `AuditEmitter`, `RealtimePublisher`. **[HECHO] en F2**, salvo `InternalAuthGuard` y el cliente HTTP interno, que llegan con su primer uso (F3). Subrutas sin Nest: `/config`, `/db` y `/telemetry` |
| `packages/auth-client` | `MerchantAuthGuard`, `UserAuthGuard`, `@CurrentMerchant`, `@MerchantRoles`: delegan la validación en `identity`. **[HECHO] en F2**, a través de `MerchantSessionVerifier` y `UserSessionVerifier` (en proceso hasta F5; desde F5, por HTTP con `HttpMerchantSessionVerifier` y `HttpUserSessionVerifier`) |
| `packages/contracts` | catálogo de eventos versionados (`PaymentCaptured.v1`…), tabla de suscripciones y DTO de las rutas `/internal/*`. Lo que hoy es contrato público sigue en `packages/shared-types`. **[HECHO]**: en F1 como `apps/api/src/contracts/events.ts` y en F2 como paquete |
| `packages/pos-connectors` | `PosConnector`, `ManualPosConnector`, cliente HTTP de `fake-pos`. **[HECHO] en F2** la interfaz; el cliente HTTP llega en F3 y `ManualPosConnector` con D-02 |

Estructura del monorepo resultante:

```
apps/        web-qr · merchant-panel                (sin cambios de comportamiento)
services/    identity · merchant-venues · table-payments · loyalty · realtime · audit · analytics · fake-psp · fake-pos
packages/    shared-types · api-client · service-kit · auth-client · contracts · pos-connectors
deploy/      gateway/ (plantilla de nginx)  ·  en la fase final: docker/ (Dockerfile común) · k8s/ (base + overlay local) · k3d/ (clúster)
tools/       db (seed, db:reset y roles de Postgres; solo desarrollo, no lo importa ningún servicio)
e2e/         Playwright: tests/ (navegador) + system/ (pruebas de sistema contra el gateway)
```

`apps/api` desaparece al final de la migración. **[HECHO] en F6.**

### 3.3 Comunicación

**Síncrona (REST/JSON, `/internal/*`):**
- No la enruta el gateway. Se autentica con un secreto compartido en cabecera (`INTERNAL_SERVICE_SECRET`), siguiendo el patrón de `INTERNAL_PROXY_SECRET`, con timeout y errores RFC 9457.
- Direcciones: cada servicio declara en su `config/env.ts` solo las de los servicios a los que llama (`internalUrls`, `service-kit/config`), así su configuración dice de quién depende. Fuera de producción valen localhost; en producción son obligatorias y el servicio no arranca si falta alguna (`missingInternalUrls`), para no llamar a localhost dentro de un contenedor. No se exigen `FAKE_PSP_URL`, `FAKE_POS_URL` ni `API_BASE_URL` (este último solo lo usa el PSP simulado): en producción los simuladores ya están prohibidos. [HECHO]
- Llamadas previstas:

| Desde | Hacia | Para qué |
|---|---|---|
| todos los que tienen panel o comensal | `identity` `POST /internal/sessions/merchant` y `/user` | Validar la sesión con los mismos criterios que hoy (rol, estado y doble factor leídos al momento) |
| `table-payments`, `realtime` | `merchant-venues` `GET /internal/qr/:code`, `/internal/tables/:id/context` | Contexto de mesa: local, comercio, estado `ACTIVE`/`ONBOARDING`, propinas. Se mantiene la cache de 30 s (ADR-025) |
| `loyalty` | `table-payments` `POST /internal/payments/:id/claim` | Reclamar los puntos: asigna el usuario de forma atómica (`UPDATE … WHERE user_id IS NULL OR user_id = $u RETURNING`) y devuelve importes y comercio |
| `loyalty` | `table-payments` `POST /internal/coupons` | Entrega directa, tras el commit, del cupón que loyalty acaba de emitir (idempotente por id; si falla, llega por `CouponIssued.v1`). En F1: `PaymentsDirectory.materializeCoupon` |
| `table-payments` | `loyalty` `GET /internal/payments/:id/points` | Puntos del justificante |
| `audit` | `identity` `GET /internal/merchant-users?ids=` | Emails de los actores del registro de actividad |
| `fake-pos` | `table-payments` `GET /internal/tables/payment-qr-state` | Último QR de cada mesa en el simulador (ADR-023) |

**Asíncrona (eventos):**
- Cada servicio tiene su `outbox_events` en su esquema y su relé.
- **Una cola por consumidor** (`domain-events.<servicio>`): el relé publica cada evento en las colas suscritas según `packages/contracts`. Así varios servicios reciben el mismo evento sin SNS, también en ElasticMQ.
- Los eventos llevan el estado que necesitan los consumidores (*event-carried state transfer*) para que nadie tenga que leer tablas ajenas.

| Evento | Productor | Consumidores |
|---|---|---|
| `PaymentCaptured.v1` `{paymentId, merchantId, locationId, tableId, userId?, amountCents, discountCents, tipCents, platformFeeCents, currency, capturedAt}` | table-payments | table-payments (registro en caja), loyalty (puntos), analytics |
| `PaymentUserAssigned.v1` `{paymentId, merchantId, userId}` | table-payments (al reclamar puntos) | analytics |
| `CouponIssued.v1` `{couponId, code, merchantId, userId, title, discountCents, minSpendCents, validFrom, validTo}` | loyalty | table-payments (crea el cupón con ese id) |
| `CouponRedeemed.v1` | table-payments | loyalty (contadores de promociones) |
| `QrRevoked.v1` | merchant-venues | ninguno de momento (la cache de resolución caduca en 30 s, ADR-025) |
| `AuditRecorded.v1` | todos | audit |

**Cupones** (decidido en F1): loyalty los emite en `coupon_issuances`, en la misma transacción que su apunte de puntos, y publica `CouponIssued.v1`; table-payments crea el cupón con ese id y guarda su estado (reserva y canje en la transacción del pago). Nunca hay cupón sin puntos ni puntos sin cupón. Para que el comensal lo vea al momento, loyalty lo entrega también directamente tras el commit (idempotente); el evento es la garantía si esa entrega falla.

**Registro de comercio** (decidido en F1): en dos pasos. merchant-venues crea el comercio en `ONBOARDING` (con la auditoría del alta) e identity crea el OWNER con el id ya auditado. Si el segundo paso falla, queda un comercio en `ONBOARDING` sin usuarios, que no acepta pagos.

**Auditoría:** `AuditService.record(…, tx)` pasa a ser `AuditEmitter.record(…, tx)`, que escribe un `AuditRecorded` en el outbox **dentro de la misma transacción**. La entrada sigue siendo atómica con el cambio que audita; lo que pasa a ser eventual es que aparezca en `audit_logs`. `audit` inserta de forma idempotente por el id del evento.

### 3.4 Datos

- Una base de datos `comercechat` con un esquema por servicio (`identity`, `venues`, `payments`, `loyalty`, `audit`, `analytics`, `fake_psp`, `fake_pos`). Cada servicio tiene su rol, con permisos solo sobre su esquema: la frontera la impone la base de datos, no la disciplina. **[HECHO] en F1** los esquemas y **en F6** los roles: `cc_<esquema>`, dueño de su esquema y sin permisos sobre los demás, con su `<SERVICIO>_DATABASE_URL`. Los crea `pnpm db:migrate` con el administrador (`tools/db/src/roles.ts`); `DATABASE_URL` es la del administrador y solo la usan `tools/db` y los tests.
- En F1, `outbox_events` e `idempotency_keys` siguen en un esquema común `platform`: al extraer cada servicio, tendrá las suyas en su esquema. **[HECHO] en F6**: `platform` ya no existe.
- Sin claves foráneas entre esquemas: los ids de otros servicios son columnas `uuid` sin referencia (como ya hace `audit_logs.merchant_id`, ADR-028).
- PostGIS: la extensión se crea una vez en el arranque del clúster (en local, `tools/db/src/roles.ts`, porque crear una extensión exige ser superusuario); `merchant_locations.geo` mantiene la corrección manual de ADR-019.
- Migraciones: cada servicio tiene su `drizzle.config.ts`, su carpeta `drizzle/` y su tabla de control en su esquema (`migrationsSchema`). Como no hay datos de producción, se **rehace la línea base**: una migración inicial por servicio en lugar de mover las `0000`–`0005`. Los triggers de solo inserción de ADR-028 se mantienen en `audit.audit_logs` e `identity.user_consents`.
- Redis compartido con prefijo de claves por servicio (`<servicio>:`). Los canales de tiempo real (`rt:location:*`) son un contrato común.
- Seed: uno por servicio con ids fijos y coherentes entre servicios, más un orquestador (`pnpm db:seed`) que los ejecuta en orden. Los 14 pagos históricos se cargan también en el modelo de lectura de `analytics`.

### 3.5 Despliegue mínimo (lo único de DevOps que entra)

**Durante el hito MS** (sin Docker):
- `pnpm dev`: todos los servicios con Turborepo, en `:4101`–`:4109`: `identity` en `:4101`, `merchant-venues` en `:4102`, `table-payments` en `:4103`, `loyalty` en `:4104`, `realtime` en `:4105`, `audit` en `:4106`, `analytics` en `:4107`, `fake-psp` en `:4108` y `fake-pos` en `:4109` **[HECHO] en F6**. `pnpm dev` lleva `--concurrency=20`: Turborepo admite por defecto 10 procesos persistentes y ya son 11.
- `pnpm poc:infra install|start|stop|status` (`scripts/poc-infra.mjs`): Postgres + PostGIS, Redis, ElasticMQ (Java), Mailpit y, con `--observability`, Jaeger, como procesos del usuario con los datos en `.data/` y las herramientas descargadas en `.tools/`. En Debian, Ubuntu o WSL instala lo que falte con apt y deja parados los servicios del sistema. También arranca el gateway (nginx) en `127.0.0.1:4000`, que enruta a los servicios del host. `API_BASE_URL` y los BFF no cambian.
- La CI sigue con los `services:` de GitHub Actions (Postgres 16, Redis 7, ElasticMQ).
- **Configuración de nginx:** una sola plantilla (`deploy/gateway/default.conf.template`) con los destinos como variables, para servir igual en local y en Kubernetes. En las rutas SSE (`qr/:code/events`, `merchant/events`): `proxy_buffering off` y un `proxy_read_timeout` largo. En los webhooks, el cuerpo pasa intacto, porque la firma se verifica sobre el cuerpo en bruto (ADR-015).
<a id="fase-final"></a>
**Fase final del proyecto** (después del hito MS, [ADR-030](DECISIONS.md#adr-030); el plan detallado, con la CI de [ADR-031](DECISIONS.md#adr-031), está en [DESPLIEGUE.md](DESPLIEGUE.md)):
- Una imagen por servicio, con un Dockerfile común multietapa (`turbo prune` + `pnpm deploy`).
- **Clúster k3d** (`deploy/k3d/cluster.yaml`):
  - un servidor y un registro local de imágenes del propio k3d;
  - Traefik desactivado, porque el gateway es nginx;
  - puertos del balanceador de k3d publicados en `127.0.0.1` para `web-qr` (3000) y `merchant-panel` (3001). La API no se publica (ADR-021).
- `deploy/k8s`: manifiestos con Kustomize (base + overlay `local`):
  - por servicio, un `Deployment` HTTP y, si tiene workers, otro `Deployment` con `PROCESS_ROLE=worker`, más su `Service` y un `Job` de migración;
  - el gateway como `Deployment` de nginx con su `ConfigMap` y un `Service` interno (`ClusterIP`);
  - `web-qr` y `merchant-panel` como `Deployment` con `Service` de tipo `LoadBalancer` (el balanceador integrado de k3d);
  - infraestructura del overlay local: Postgres+PostGIS (con volumen persistente), Redis, ElasticMQ y Mailpit;
  - configuración en `ConfigMap`/`Secret` generados desde `.env.local`.
- Comandos: `pnpm k8s:up` (crea el clúster si no existe, construye y sube las imágenes, aplica el overlay y espera a las migraciones), `pnpm k8s:seed` y `pnpm k8s:down`.

## 4. Fases

Cada fase termina con la misma comprobación (**«en verde»**):
- `pnpm lint`, `pnpm typecheck`, `pnpm test:unit` y `pnpm test:integration`;
- `pnpm e2e` (Playwright);
- los criterios 2–4 de SPEC §3.3: 4 pagadores a la vez en la misma mesa, webhook ×10 → un cobro y una entrada de puntos, y 100 canjes en paralelo → 1;
- un cobro completo visible como una sola traza (a partir de F1).

Las duraciones son orientativas `[HIPÓTESIS]`.

### F0. Decisión y documentación (0,5 días) · ✅ hecha el 12-nov-2026
- ADR-029 «Microservicios dentro del monorepo, como base para experimentos DevOps»; ADR-009 pasa a `Sustituida por ADR-029`.
- ADR-030 «Despliegue del MVP en Kubernetes local (k3d) con nginx como gateway»; ADR-011 pasa entera a `Sustituida por ADR-030`.
- D-07 (nube, región y CDN/WAF) abierta.
- ROADMAP:
  - hito [MS](ROADMAP.md#ms) antes de M1;
  - M0 sin Terraform ni ECS;
  - condición de «hecho» de M0 en k3d.
- ARCHITECTURE:
  - aviso de migración en el encabezado y en §2;
  - §1 (principio 3);
  - §3 (backend, gateway, despliegue y nube);
  - §4 (`services/` y `deploy/`);
  - §5 (servicio de destino de cada módulo);
  - §14 (entornos y despliegue);
  - §16.2/§16.7.
- SPEC NFR-06, CLAUDE.md, README y STRIDE §6 (fronteras de confianza nuevas: gateway, `/internal/*` y colas entre servicios).
- **No se tocan** §5 (reglas), §10, §12, §13 ni §16 de ARCHITECTURE: describen el código actual y se reescriben en la fase que lo cambie.
- **Hecho cuando:** los documentos están aprobados y enlazados por ID.

### F1. Fronteras dentro del monolito (4–5 días) · ✅ hecha el 12-nov-2026
Todo sigue en `apps/api` y desplegado como uno. Es la fase de más riesgo y la que más vale.

**Resultado** (rama `ms/f1-fronteras`, un commit por sub-paso):
- F1.1: cada carpeta de `apps/api/src` es un contexto; los movimientos se hicieron antes que las reglas para que estas fueran por carpeta.
- F1.2: dependency-cruiser en `pnpm lint`, con 93 violaciones de partida y el esquema Drizzle repartido por contexto.
- F1.3: fachadas `public/` (`IdentityDirectory`, `VenuesDirectory`, `PaymentsDirectory`, `LoyaltyDirectory`), registro en dos pasos y rutas SSE en realtime.
- F1.4: catálogo de eventos (`src/contracts/events.ts`), una cola por consumidor, cupones por evento y modelo de lectura de analítica.
- F1.5: `AuditEmitter` por outbox.
- F1.6: un esquema de Postgres por contexto, sin claves foráneas entre ellos, `payments.payment_qr_codes` y nueva línea base de migraciones (`pnpm db:reset` para las bases locales anteriores).
- F1.7: contexto de traza en colas y outbox, comprobado en Jaeger.
- Cero violaciones de dependencias. Verde en cada paso: lint, typecheck, 99 tests unitarios y de integración, y `pnpm e2e`.

**Lo que cambia para quien usa la app:** el cupón llega a table-payments por evento (con entrega directa para que se vea al momento); el registro de actividad, la analítica y los contadores de promociones se actualizan con un retraso de menos de un segundo [HIPÓTESIS: medido solo en local].

**Plan original:**
1. dependency-cruiser con las reglas de [§3.1](#31-servicios-y-lo-que-poseen-hipótesis): un módulo solo importa la API pública de otro.
2. Reagrupar los módulos según los servicios de destino (por ejemplo, `tables` y `payments` en `table-payments`; cupones a `table-payments`).
3. Sustituir cada acceso cruzado de [§2.3](#23-lo-que-hay-que-resolver-hecho) por una llamada a un servicio público con la misma forma que la futura ruta `/internal/*`, o por un evento.
4. Eventos con estado (`PaymentCaptured.v1` enriquecido) y relé con una cola por consumidor.
5. `AuditEmitter` por outbox.
6. Un esquema de Postgres por servicio y sin claves foráneas entre esquemas (nueva línea base de migraciones).
7. Propagar el contexto de traza en los mensajes de cola (pendiente de ADR-027).
- **Hecho cuando:** dependency-cruiser no da violaciones, ninguna consulta cruza esquemas y todo está en verde.

### F2. Paquetes compartidos y gateway (2–3 días) · ✅ hecha el 13-nov-2026

**Resultado** (rama `ms/f2-paquetes-gateway`, un commit por sub-paso):
- F2.1–F2.4: `packages/contracts`, `packages/pos-connectors`, `packages/service-kit` y `packages/auth-client`. Nest, Drizzle, pg y zod son peerDependencies: una sola copia en el proceso (comprobado).
- F2.5: gateway nginx (`deploy/gateway/default.conf.template`, servicio `gateway` de docker compose en `:4000`; desde el 13-nov-2026, sin Docker: `pnpm poc:infra`); la API pasa a `:4100` y `pnpm poc:keys` migra los `.env.local` antiguos. Las 47 rutas de la API llegan al servicio dueño de su controlador (cabecera `X-CC-Upstream`); lo demás, 404 en problem+json.
- Encontrado al comprobar la telemetría: con `TELEMETRY=on`, el hook ESM de OpenTelemetry descarta los nombres que llegan al índice del kit por dos `export *` y la API no arrancaba. Corregido y vigilado por un test.
- Verde: lint, typecheck, 84 tests de la API y 17 del kit, `pnpm e2e` a través del gateway y trazas completas en Jaeger.

**Plan original:**
- Extraer `service-kit`, `auth-client`, `contracts` y `pos-connectors`.
- Crear `deploy/gateway/nginx.conf` con la tabla de rutas y el servicio `gateway` en docker compose (hoy, sin Docker, lo arranca `pnpm poc:infra`). Al principio todas las rutas apuntan a `apps/api`, que pasa a escuchar en otro puerto.
- **Hecho cuando:** web-qr y panel funcionan a través del gateway y todo está en verde.

### F3. Simuladores (1–2 días) · ✅ hecha el 13-nov-2026

**Resultado** (rama `ms/f3-simuladores`):
- F3.1: `services/fake-psp` (puerto 4108): app Nest propia con su configuración, su esquema `fake_psp` y sus migraciones, y la entrega de webhooks. La API le llama por `/v1/internal/psp/*` y le pasa en cada sesión la URL del webhook. `service-kit` gana `InternalAuthGuard` e `InternalHttpClient` (secreto `INTERNAL_SERVICE_SECRET`, timeout, `traceparent` y errores RFC 9457).
- F3.2: `services/fake-pos` (puerto 4109): la pantalla del TPV del panel y la interfaz de caja (`/v1/internal/pos/*`). La API usa `FakePosHttpConnector` (`pos-connectors`) y ofrece al simulador sus primeras rutas internas: sesiones del panel (identity), locales y mesas (merchant-venues) y QR de cobro (table-payments). `HttpMerchantSessionVerifier` en `auth-client`.
- F3.3: la firma del webhook del PSP simulado pasa a `contracts` y el seed a `apps/api/scripts/seed.ts`, para que la API no dependa en ejecución de ningún servicio de `services/`. Sin eso, `pnpm dev` reiniciaba la API al arrancar (encontrado con el E2E).
- Las rutas internas son `/v1/internal/*` (el prefijo global de Nest), no `/internal/*`. El gateway no las enruta.
- Migraciones: cada simulador tiene las suyas, con su tabla de control en su esquema; las 0002 y 0003 de la API quitan esos esquemas de su línea base. `pnpm db:migrate` aplica primero las de la API y después las de `services/*`.
- Tests de la API: cada fichero levanta en su proceso la API y los dos simuladores (puertos fijos por worker de Vitest) y siguen escribiendo directamente en las tablas de la caja. Esto adelanta parte de las pruebas de sistema de §5.
- Verde: lint, typecheck, unitarios, 53 de integración (con el modo caos y la caja caída), `pnpm e2e` y trazas en Jaeger que unen API, caja y PSP en la misma traza.

**Plan original:**
- `fake-psp` y `fake-pos` como servicios; `FakePaymentProvider` y `FakePosConnector` pasan a ser clientes HTTP.
- **Hecho cuando:** el modo caos (`FAKE_PSP_CHAOS=on`) y la caída simulada de la caja siguen pasando sus tests.

### F4. Servicios periféricos (2–3 días) · ✅ hecha el 11-dic-2026

**Resultado** (rama `ms/f4-perifericos`, un commit por sub-paso):
- F4.1: `services/audit` (puerto 4106): consume `AuditRecorded.v1` y sirve `/v1/merchant/audit`. Su esquema `audit` tiene su propio trigger de solo inserción (ADR-028); la función de `platform` queda solo para `identity.user_consents`. La API le da los emails de los actores por `POST /v1/internal/merchant-users/emails` (identity). `service-kit` gana `DomainEventsConsumer` (y `DomainEventsModule`): consume la cola de un contexto sin leer ningún outbox, para los servicios que solo reciben eventos; `OutboxRelayService.on` delega en él.
- F4.2: `services/analytics` (puerto 4107): el modelo de lectura `payment_facts` con `PaymentCaptured.v1` y `PaymentUserAssigned.v1`, y `/v1/merchant/analytics`. El seed carga los pagos históricos con el esquema del servicio.
- F4.3: `services/realtime` (puerto 4105): los SSE de la mesa y del panel desde el pub/sub de Redis, sin tablas (su `/v1/health` solo comprueba Redis). Resuelve el QR por `GET /v1/internal/venues/qr/:code`, con los mismos errores que la ruta pública, y los locales del comercio por la ruta interna de F3.
- Migraciones: la API quita los esquemas `audit` (0004) y `analytics` (0005) de su línea base, y cada servicio los crea con las suyas. Las entradas locales anteriores del registro de actividad se pierden; `pnpm db:seed` recarga la analítica.
- El gateway enruta las rutas de los tres a sus servicios (`pnpm poc:infra start` lo vuelve a generar).
- Tests de la API: `startServices` (antes `startSimulators`) levanta también los tres servicios en el proceso. El aviso en tiempo real se comprueba con un SSE real contra `realtime`.
- Como en F3, los servicios usan todavía la `DATABASE_URL` común: el rol de Postgres por servicio ([§3.4](#34-datos)) sigue pendiente.
- Verde: lint (0 violaciones de dependencias), typecheck, unitarios, 53 de integración, `pnpm db:reset` desde una base vacía y `pnpm e2e` a través del gateway: sala «Pagada» en 0,9 s (criterio 5) y registro de actividad del comercio nuevo. En una de cuatro ejecuciones de la integración falló una vez «4 pagadores simultáneos por platos» por tiempo de espera de la caja; no se repitió [HIPÓTESIS, desde F6: la carrera de fake-pos que la prueba de sistema hizo fallar siempre (pagos simultáneos que no cerraban la cuenta, ver F6); en la integración, el modo caos espacia los webhooks y la hace rara. No se reprodujo con la integración].

**Plan original:**
- `realtime`, `audit` y `analytics` (modelo de lectura a partir de `PaymentCaptured`).
- **Hecho cuando:** la sala del panel se actualiza en < 3 s (criterio 5) y el registro de actividad muestra las entradas de todos los servicios.

### F5. `identity` y `merchant-venues` (3–4 días) · ✅ hecha el 11-dic-2026

**Resultado** (rama `ms/f5-identity-venues`, un commit por sub-paso):
- F5.1: cada servicio tiene su outbox en su esquema ([§3.4](#34-datos)): `service-kit` gana `outboxEventsTable(esquema)` y `OutboxModule.forRoot(tabla)`; sin argumento, la API sigue con `platform.outbox_events`. `auth-client` gana `HttpUserSessionVerifier` y los proveedores `httpMerchantSessionVerifier` y `httpUserSessionVerifier`, que validan en identity (`IDENTITY_INTERNAL_URL`, en la configuración base; desde la revisión de F6, cada servicio declara solo las direcciones que usa, ver [§3.3](#33-comunicación)).
- F5.2: `services/identity` (puerto 4101): sesiones del panel (contraseña y doble factor TOTP, ADR-025) y del comensal (código de un solo uso), consentimientos y `/v1/internal/sessions/{merchant,user}`. El directorio de usuarios del comercio para merchant-venues y audit está en `/v1/internal/merchant-users/*`. Su esquema `identity` tiene su outbox (la auditoría de accesos sale por él) y su propio trigger de solo inserción en `user_consents` (ADR-016, ADR-028). La función de `platform` ya no la usa nadie y se quita. Pide los nombres de los comercios de los consentimientos a merchant-venues.
- F5.3: `services/merchant-venues` (puerto 4102): registro de comercios (en dos pasos con identity), locales, mesas y QR estáticos (emisión, firma, resolución con cache de 30 s y revocación). Su directorio para el resto está en `/v1/internal/venues/*` (gana `GET merchants/:id`). Esquema `venues` con su outbox (`QrRevoked.v1` y auditoría). La API usa `VenuesClient` (HTTP, mismas firmas que el antiguo `VenuesDirectory`) en table-payments y loyalty. realtime y fake-pos piden QR, locales y mesas a merchant-venues (`VENUES_INTERNAL_URL`, en la configuración base). La URL viva de la web QR (`webQrBaseUrlReader`) pasa a `service-kit/config`, porque la usan la API y merchant-venues.
- Migraciones: la API quita los esquemas `identity` (0006) y `venues` (0007) de su línea base, y cada servicio los crea con las suyas (en `venues`, con PostGIS y la corrección de `geography` de ADR-019). Los datos locales anteriores se pierden; `pnpm db:seed` los recrea con los paquetes de los dos servicios.
- La API ya no tiene `JWT_*`, `PII_ENCRYPTION_KEY`, `SMTP_URL`, `OTP_SENDER`, `AUTH_PROVIDER` ni `QR_HMAC_SECRET` en su configuración: son de identity o de merchant-venues.
- Tests de la API: `startServices` levanta también identity (con `otpSender` opcional, para leer los códigos) y merchant-venues. `routed()` (`test/simulators.ts`) envía cada ruta a su servicio como el gateway, e `issueTableQr()` emite QR con el `QrService` de merchant-venues.
- Como en F3 y F4, los servicios usan la `DATABASE_URL` común: el rol de Postgres por servicio sigue pendiente. identity y merchant-venues no usan `Idempotency-Key`, así que `platform.idempotency_keys` queda solo para la API.
- Verde: lint (0 violaciones de dependencias), typecheck, unitarios, 53 de integración, `pnpm db:reset` desde una base vacía y `pnpm e2e` a través del gateway (2 de 2, con `alta-comercio.spec.ts`: registro con doble factor, local con mesas y QR que acepta pagos). Dos veces, justo después de cambiar el código, el unitario de `service-kit` falló dentro de `pnpm test:unit`; en 6 ejecuciones forzadas posteriores no se repitió y no quedó la salida del fallo [HIPÓTESIS, desde F6: la caché de módulos de Vitest compartida, ver F6; en F6 sí quedó la salida (`ENOTEMPTY` en `node_modules/.vitest-cache`) en otros paquetes, y no se ha vuelto a ver tras corregirla].

**Plan original:**
- `identity` sirve `/internal/sessions/*`.
- `merchant-venues` sirve la resolución de QR y el contexto de mesa.
- Alta de comercio con doble factor de extremo a extremo (`merchant-onboarding`, `alta-comercio.spec.ts`).
- **Hecho cuando:** la condición de «hecho» de M0 sigue cumpliéndose en local.

### F6. `loyalty` y `table-payments` (3–4 días) · ✅ hecha el 11-dic-2026

**Resultado** (rama `ms/f6-loyalty-table-payments`, un commit por sub-paso):
- F6.1: `services/loyalty` (puerto 4104): programas, puntos, recompensas, promociones y emisión de cupones, con su outbox y su tabla de `Idempotency-Key` en el esquema `loyalty` (`service-kit` gana `idempotencyKeysTable(esquema)` e `IdempotencyModule.forRoot(tabla)`). Reclama pagos (`POST /v1/internal/payments/:id/claim`) y materializa cupones (`POST /v1/internal/coupons`) en table-payments con `PaymentsClient`; table-payments le pide los puntos del justificante (`POST /v1/internal/loyalty/receipt-points`) y, si loyalty no responde, muestra el justificante sin puntos. Contratos en `packages/contracts/src/payments.ts`. fake-pos llama a table-payments por `PAYMENTS_INTERNAL_URL`.
- Caché de Vitest por paquete: con Turborepo, varios paquetes vaciaban a la vez la caché de módulos común de Vitest 5 (`node_modules/.vitest-cache` en la raíz) y uno fallaba con `ENOTEMPTY`. Cada paquete tiene ahora la suya (`fsModuleCachePath`). Es la causa probable del fallo de F5 ([HIPÓTESIS]).
- F6.2: `apps/api` pasa a ser `services/table-payments` (puerto 4103, `@comercechat/table-payments`), con `src/table-payments/*` aplanado en `src/*`. Su outbox y sus `Idempotency-Key` pasan a su esquema `payments`, y `platform` desaparece. Línea base nueva (una `0000` en lugar de las `0000`–`0008` de la API): las bases locales anteriores necesitan `pnpm db:reset` una vez, y `pnpm db:migrate` lo avisa. El gateway envía `/v1/health` y `/docs` a table-payments; `pnpm poc:keys` cambia `API_PORT` por `TABLE_PAYMENTS_PORT` en los `.env.local` antiguos. `startTelemetry` pide el nombre del servicio.
- F6.3: seed y `db:reset` en `tools/db` (`@comercechat/db-tools`), un paquete solo de desarrollo del que no depende ningún servicio. Sustituye al «seed por servicio con orquestador» de [§3.4](#34-datos): uno solo que escribe con los paquetes de cada servicio es más simple y basta mientras no haya datos de producción.
- F6.4: dependency-cruiser en la raíz (`.dependency-cruiser.cjs`, `pnpm lint:deps`, dentro de `pnpm lint` y del `pre-push`): un servicio no importa de otro, un paquete no importa servicios y no hay ciclos. Sustituye a las reglas entre contextos de `apps/api`.
- F6.5: pruebas de sistema en `e2e/system/dinero.spec.ts` (proyecto `sistema` de Playwright, dentro de `pnpm e2e`, después del recorrido en navegador): los criterios 2, 3 y 4 de SPEC §3.3 contra el gateway con todos los servicios arrancados, solo con rutas públicas y como las llaman las apps Next. Encontraron una carrera en fake-pos: varios pagos simultáneos de la misma mesa no veían los de los demás y ninguno cerraba la cuenta aunque entre todos la cubrieran; ahora la cuenta se bloquea (`FOR UPDATE`) al registrar un pago. Las pruebas en proceso de `services/table-payments/test` se quedan (corren en la CI, sin gateway).
- F6.6: un rol de Postgres por servicio ([§3.4](#34-datos)). El migrador de drizzle ejecuta siempre `CREATE SCHEMA IF NOT EXISTS`, que exige permiso CREATE sobre la base de datos aunque el esquema exista; los servicios migran con `migrateSchema` (`service-kit/db`), que hace lo mismo sin esa sentencia. Las líneas base ya no crean esquemas ni PostGIS. Los tests de integración preparan los datos de otros esquemas con la conexión del administrador (`adminDb()`). Comprobado que un rol no puede leer otro esquema ni crear esquemas.
- Verde: lint (0 violaciones de dependencias), typecheck, unitarios, 53 de integración, `pnpm build`, `pnpm db:reset` desde una base vacía y `pnpm e2e` a través del gateway: 5 de 5 (alta de comercio, recorrido completo y los criterios 2, 3 y 4). Ejecutar `pnpm e2e` muchas veces seguidas agota el límite de 5 altas de comercio por hora e IP (`merchantRegister`) y falla el alta con «Demasiadas peticiones»: es el límite, no un fallo.

**Plan original:**
- `loyalty` sale con `claim` y la emisión de cupones por `/internal/*`.
- Lo que queda de `apps/api` es `table-payments`: se renombra y se mueve a `services/`.
- **Hecho cuando:** los tres criterios de concurrencia e idempotencia pasan contra el gateway y `apps/api` ya no existe.

### Fase final (fuera del hito MS): dockerización y Kubernetes local con k3d (2–3 días)
Antes era la F7 de este hito. Desde el 13-nov-2026 es la última fase del proyecto: el hito MS termina con F6.
- Imágenes, clúster k3d, manifiestos Kustomize y overlay local ([§3.5](#fase-final)).
- `pnpm k8s:up`, `pnpm k8s:seed`, `pnpm k8s:e2e` y `pnpm k8s:down`.
- CI: imágenes en cada PR y e2e contra k3d en `master` ([ADR-031](DECISIONS.md#adr-031)).
- Plan, sub-pasos D1–D6 y puntos a comprobar: [DESPLIEGUE.md](DESPLIEGUE.md).
- Separar procesos ya es posible: todos los servicios arrancan con `startService` (service-kit), que con `PROCESS_ROLE=worker` no abre el puerto y vacía las trazas al apagar. Cada servicio puede desplegarse como `Deployment` HTTP y otro worker con la misma imagen `[HECHO]`.
- **Hecho cuando:** `pnpm e2e` pasa contra el despliegue en k3d, y un comercio de pruebas se registra con doble factor y crea un local con mesas en k3d (la condición de «hecho» de M0, con k3d en lugar de staging en AWS).

**Total orientativo:** 16–22 días de trabajo hasta F6, más 2–3 de la fase final `[HIPÓTESIS]`.

## 5. Estrategia de pruebas

- Los tests unitarios se mueven con su código.
- Los E2E de `apps/api/test/*.e2e-spec.ts` se dividen (en F6 se quedaron en `services/table-payments/test`, con todos los servicios en proceso, y los criterios de dinero se añadieron como pruebas de sistema en `e2e/system/dinero.spec.ts`):
  - **de servicio:** cada servicio contra su esquema, con los demás simulados en `/internal/*`;
  - **de sistema** (`e2e/system/`): los escenarios de dinero (`payments`, `split-realtime`, `loyalty-coupons`, `queue-sqs`, `security`) contra el gateway con todos los servicios arrancados.
- Pruebas de contrato de eventos y de rutas internas con los esquemas zod de `packages/contracts`.
- `merchantLogin` (`test/merchant-session.ts`) pasa a un helper compartido de pruebas de sistema.

## 6. Riesgos

| Riesgo | Mitigación |
|---|---|
| Romper una invariante de dinero al mover código | El núcleo ACID no se parte (decisión 3). Los criterios 2–4 se ejecutan al final de cada fase |
| La validación de sesión por red añade latencia (NFR-03: p95 < 300 ms) | Una llamada interna por petición dentro del clúster; si hace falta, cache corta en Redis invalidada en logout o cambio de rol `[HIPÓTESIS]` |
| La auditoría pasa a ser eventual | Se escribe en el outbox dentro de la transacción: no se pierde ninguna entrada, solo llega con retraso |
| Pérdida o duplicado de eventos en el reparto por consumidor | Outbox + procesadores idempotentes (ya lo exige ADR-026) y DLQ por cola |
| Más procesos en local (10 servicios + 2 apps) | Turborepo con `--filter`; perfiles de arranque en `pnpm dev` |
| Trazas cortadas entre petición y trabajo | Propagación de contexto en F1 |

## 7. Impacto en la documentación

- `DECISIONS.md`: ADR-029 y ADR-030 nuevas; ADR-009 sustituida; ADR-011 sustituida en su parte de despliegue; referencias en ADR-021/022/025/026/027/028 donde citan módulos, `apps/api` o ECS (por ejemplo, el SIGTERM «en ECS» y que «las colas las crea Terraform» de ADR-026).
- `ARCHITECTURE.md`: §2, §3 (fila Cloud), §4, §5, §10 (esquemas por servicio), §12, §13, §14 (entornos y despliegue) y §16.
- `ROADMAP.md`: nuevo hito de migración y revisión de M0 (Terraform, ECS y staging en AWS).
- `CLAUDE.md`, `README.md`, `DEMO.md` (comandos y puertos) y `STRIDE.md` (gateway y `/internal/*`).

<a id="decisiones-pendientes"></a>
## 8. Decisiones tomadas en la revisión (12-nov-2026)

1. **Kubernetes local:** k3d.
2. **Gateway:** nginx.
3. **ADR-011:** el MVP se despliega en Kubernetes local (k3d) en lugar de ECS Fargate. ADR-011 se sustituye entera (ADR-030); la nube, la región y el CDN/WAF quedan en D-07.
4. **(13-nov-2026) Sin Docker hasta el final:** se quitan docker compose y toda la dockerización. La infraestructura local la instala y arranca `pnpm poc:infra` (ElasticMQ con Java, versiones de la distribución: PostgreSQL ≥ 16 y Redis ≥ 7 en local; 16 y 7 en CI). La dockerización y k3d pasan a ser la última fase del proyecto, después del hito MS; ADR-030 sigue aceptada. La CI no cambia. *(11-dic-2026: en la fase final, la CI añade imágenes y e2e contra k3d, [ADR-031](DECISIONS.md#adr-031).)*

<a id="recomendaciones-devops"></a>
## 9. Recomendaciones para los experimentos DevOps (fuera de este plan)

- **CI/CD:** construir solo los servicios afectados (`turbo --filter=...[origin/master]`); publicar imágenes en un registro; escaneo de imágenes (Trivy) y SBOM. (Construir las imágenes en cada PR y el e2e contra k3d sí entran en la fase final: [ADR-031](DECISIONS.md#adr-031).)
- **Empaquetado y entrega:** overlays de Kustomize por entorno; GitOps con Argo CD o Flux; despliegues *canary* o *blue/green* con Argo Rollouts.
- **Desarrollo en el clúster:** Tilt o Skaffold.
- **Seguridad:** mTLS entre servicios con una malla (Linkerd o Istio) en lugar del secreto compartido; `NetworkPolicy` para que solo el gateway llegue a las rutas públicas; External Secrets o Sealed Secrets.
- **Observabilidad:** OpenTelemetry Collector, Prometheus + Grafana, Loki y Jaeger/Tempo dentro del clúster.
- **Resiliencia y escala:** HPA (por ejemplo, del worker de `table-payments` según la profundidad de la cola), PodDisruptionBudgets, *readiness/liveness probes* sobre `/health`.
- **Pruebas:** carga con k6 frente a los objetivos de M5 (50 pagos/s y 2.000 conexiones SSE); caos con Chaos Mesh junto al modo caos del PSP simulado.
- **Entrada al clúster:** ingress-nginx (o Gateway API) delante de `web-qr` y `merchant-panel` en lugar del balanceador de k3d, con TLS de cert-manager.
- **Infraestructura en la nube (si se sale de local):** Terraform con un Kubernetes gestionado (EKS u otro), base de datos y Redis gestionados, y SQS con DLQ creadas por Terraform (ADR-026). Los mismos manifiestos con otro overlay de Kustomize.
