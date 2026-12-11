# ComerceChat

*Pedir, pagar y volver* para restaurantes con servicio en mesa: web QR sin instalación, puntos y cupones del propio comercio y panel con CRM. Esta rama contiene la **PoC local** ([SPEC §3.3](docs/SPEC.md#poc), [ARCHITECTURE §16](docs/ARCHITECTURE.md#poc-local)).

**Estado:** **PoC completa** (hitos P1–P4) ([ROADMAP §2](docs/ROADMAP.md#poc)): mesas y QR firmados, cuenta leída de una caja simulada, pago con un PSP simulado (webhooks firmados, idempotencia, worker), dividir la cuenta entre varios comensales, cobro con QR desde la caja, vista de sala, tiempo real, alta del comensal con código, puntos, recompensas, cupones, promoción «Vuelve y te invitamos» y analítica. Recorrido manual: [docs/DEMO.md](docs/DEMO.md).

## Requisitos

- Node 22 (ver `.nvmrc`) y pnpm (se activa con `corepack enable pnpm`; la versión está fijada en `package.json`).
- Sin Docker: PostgreSQL 16 o superior con PostGIS, Redis 7 o superior, nginx y Java 17 o superior (para ElasticMQ). En Debian, Ubuntu o WSL los instala `pnpm poc:infra install` con apt, y descarga Mailpit y ElasticMQ en `.tools/`. En macOS: `brew install postgresql@17 postgis redis nginx openjdk mailpit`. La dockerización llega al final del proyecto ([MIGRACION §4](docs/MIGRACION.md#4-fases)).

```bash
pnpm poc:infra install
```

## Puesta en marcha

```bash
pnpm install
```

```bash
pnpm poc:up
```

`poc:up` genera `.env.local` con secretos aleatorios (solo la primera vez), arranca la infraestructura local (`pnpm poc:infra start`: Postgres, Redis, Mailpit, ElasticMQ y el gateway, como procesos de tu usuario con los datos en `.data/`), aplica migraciones, carga los datos de prueba y arranca todas las apps:

| App | URL | Notas |
|---|---|---|
| Panel del comercio | http://localhost:3001 | `owner@casapepe.test` / `poc1234` + código de `pnpm poc:totp` (también `staff@casapepe.test`, sin doble factor, y `owner@tascadeana.test`). Comercios nuevos: `/registro` |
| Web QR | http://localhost:3000/t/{código} | Escanea un QR del panel |
| API + Swagger | http://localhost:4000/docs | A través del gateway nginx (lo sirve table-payments, en el 4103). OpenAPI en `/docs/openapi.json`; cada servicio de `services/` tiene el suyo en su puerto (p. ej. http://localhost:4106/docs) |
| Mailpit | http://localhost:8025 | OTP y emails (a partir de P4) |
| ElasticMQ (SQS) | http://localhost:9325 | Colas SQS en local; se usan con `QUEUE_DRIVER=sqs` (ADR-026) |
| Jaeger (opcional) | http://localhost:16686 | Trazas con `TELEMETRY=on` y `pnpm poc:infra start --observability` (ADR-027) |

### Probar un pago (P2)

1. En el panel, abre **Simulador de caja**: las mesas 1–3 ya tienen cuenta abierta; añade platos a cualquier otra.
2. Vuelve a **Mesas y QR** y abre (o escanea) el QR de una mesa con cuenta: verás la cuenta, eliges propina y pulsas **Pagar**.
3. En la página del **PSP simulado** elige: pagar, pagar con 3DS, o simular una tarjeta rechazada.
4. Llegas al justificante. En el simulador de caja la mesa aparece **Cerrada** con el pago de ComerceChat.
5. Desde el simulador puedes **simular una caída del TPV**: la web QR pedirá avisar al personal.

### Puntos, cupones y analítica (P4)

1. Paga una mesa y, en el justificante, **guarda tus puntos** con el número de demo **600 000 000** y el código **000000** (cualquier otro número recibe el código en la consola del servicio identity y en Mailpit).
2. Recibes el cupón **«Vuelve y te invitamos»**: aplícalo al pagar otra mesa (con 20 € o más).
3. En **Mis puntos y cupones** canjea puntos por recompensas.
4. En el panel: **Analítica** (hoy, 7 o 30 días) y **Promociones**.

### Dividir la cuenta y cobrar con QR desde la caja (P3)

1. Abre en el panel la **Sala** (se actualiza sola) y, en dos o más móviles, el QR de una mesa con cuenta.
2. En cada móvil elige **qué pagas**: todo lo pendiente, a partes iguales, solo tus platos u otro importe. Mientras uno paga, los demás ven «Pagando ahora otros comensales» y no pueden pagar lo mismo.
3. **Cobrar con QR desde la caja**: en el **Simulador de caja**, pulsa «Cobrar con QR» en una mesa. Sale un QR por lo que queda por pagar; el cliente lo escanea, paga y la mesa pasa a «Cobrado con QR» al instante. Caduca a los 5 min y solo admite un pago.
4. Si un comensal abandona el pago, en su página de estado puede **liberar su parte**.

Por el túnel (`pnpm poc:tunnel`) el móvil se actualiza cada ~3 s en lugar de al instante: el túnel rápido de Cloudflare no deja pasar SSE ([ADR-022](docs/DECISIONS.md#adr-022)).

### Probar desde el móvil

```bash
pnpm poc:up --tunnel
```

Arranca un túnel HTTPS de Cloudflare (`cloudflared`, que se descarga en `.tools/` la primera vez; en macOS, `brew install cloudflared`) y pone su URL `https://xxxx.trycloudflare.com` en `WEB_QR_BASE_URL`. Los QR del panel apuntan entonces a esa URL: escanéalos desde la pantalla con el móvil, en wifi o con datos. Solo se expone la web QR (puerto 3000); la API y el panel siguen siendo locales. **Cualquiera con la URL puede abrir la web QR mientras el túnel esté activo.**

- Con la app ya arrancada: `pnpm poc:tunnel`. No hace falta reiniciar: en desarrollo la API relee `WEB_QR_BASE_URL` de `.env.local` y la web QR acepta cualquier `*.trycloudflare.com`.
- Volver a local: `pnpm poc:tunnel --stop`.
- **La URL cambia si el túnel se reinicia** (p. ej. al reiniciar el PC, que lo para). Si los QR dejan de abrir en el móvil, vuelve a ejecutar `pnpm poc:tunnel`: recoge la URL nueva. No hace falta regenerar los QR.

## Comandos

| Comando | Qué hace |
|---|---|
| `pnpm dev` | Arranca los servicios (:4101–:4109), detrás del gateway del :4000, web QR (:3000) y panel (:3001) en modo desarrollo. El gateway y el resto de la infraestructura los levanta `pnpm poc:infra start` |
| `pnpm lint` · `pnpm typecheck` · `pnpm build` | Calidad y build de todo el monorepo (Turborepo) |
| `pnpm test` | Todos los tests (Vitest): unitarios + integración. La integración necesita la infraestructura arrancada (`pnpm poc:infra start`) |
| `pnpm test:unit` · `pnpm test:integration` | Solo unitarios (sin infraestructura, cacheados por Turbo) · solo integración (`services/table-payments/test`, levanta todos los servicios en su proceso; con `pnpm poc:infra start`) |
| `pnpm format` · `pnpm format:check` | Formatea con Prettier · comprueba el formato sin escribir |
| `pnpm db:generate` | Genera una migración SQL a partir de cambios en `services/<servicio>/src/schema` |
| `pnpm db:migrate` | Crea los roles de Postgres de cada servicio (con el administrador) y aplica las migraciones de cada servicio con su rol |
| `pnpm db:seed` | **Borra** y recrea los datos de prueba |
| `pnpm db:reset` | **Borra** la base de datos local entera, migra y carga el seed. Necesario una vez si tu base es anterior a MS F6 (línea base nueva; `pnpm db:migrate` lo avisa) |
| `pnpm poc:keys [--force]` | Genera `.env.local` desde `.env.example` |
| `pnpm poc:tunnel [--stop]` | Túnel HTTPS para abrir la web QR desde el móvil |
| `pnpm poc:stop` | Para lo que quede en marcha en los puertos 3000/3001/4101–4109 |
| `pnpm poc:infra install` · `start [--observability]` · `stop` · `status` | Infraestructura local sin Docker: instala lo que falte, la arranca (Jaeger con el flag), la para o muestra su estado |
| `pnpm poc:totp` | Código actual del doble factor de los OWNER de prueba (ADR-025) |
| `pnpm e2e` | Recorrido completo en navegador (Playwright) y pruebas de sistema de los criterios de dinero contra el gateway. **Recarga los datos de prueba.** La primera vez: `pnpm --filter @comercechat/e2e e2e:install` |

Git hooks (Husky, se instalan con `pnpm install`): el `pre-commit` pasa ESLint y Prettier sobre los ficheros preparados (lint-staged) y el `pre-push` ejecuta `lint`, `lint:deps` (dependencias entre servicios), `typecheck` y `test:unit`. Si el hook no encuentra `pnpm` (p. ej. al hacer commit desde un IDE), añade tu `PATH` en `~/.config/husky/init.sh`.

## Estructura

```
apps/web-qr          Next.js 16 · lo que ve el comensal al escanear
apps/merchant-panel  Next.js 16 · panel del comercio
packages/shared-types  enums y contratos de la API compartidos
packages/service-kit   núcleo común de los servicios (colas, outbox, auditoría, telemetría…)
packages/auth-client   guards de sesión · packages/contracts eventos · packages/pos-connectors caja
packages/ui            componentes compartidos de las apps Next (LiveRefresh)
deploy/gateway         gateway nginx de la API (:4000)
services/identity      sesiones del panel y del comensal (:4101)
services/merchant-venues  comercios, locales, mesas y QR (:4102)
services/table-payments   cuenta, pago, reparto, QR de cobro y cupones (:4103) · NestJS 12 (ESM) · Drizzle · Postgres/PostGIS · Redis
services/loyalty       puntos, recompensas y promociones (:4104)
services/realtime      avisos en tiempo real por SSE (:4105)
services/audit         registro de actividad (:4106)
services/analytics     analítica del panel (:4107)
services/fake-psp      PSP simulado como servicio aparte (:4108)
services/fake-pos      software de caja simulado como servicio aparte (:4109)
tools/db               seed, db:reset y roles de Postgres (solo desarrollo)
e2e                    Playwright: navegador (tests/) y pruebas de sistema (system/)
```

Documentación de diseño en [`docs/`](docs): [SPEC](docs/SPEC.md) · [ARCHITECTURE](docs/ARCHITECTURE.md) · [DECISIONS](docs/DECISIONS.md) · [ROADMAP](docs/ROADMAP.md) · [DEMO](docs/DEMO.md) · [STRIDE](docs/STRIDE.md) · [MIGRACION](docs/MIGRACION.md) · [DESPLIEGUE](docs/DESPLIEGUE.md).

**Microservicios** ([ADR-029](docs/DECISIONS.md#adr-029), [ADR-030](docs/DECISIONS.md#adr-030)): el backend son los servicios de `services/`, detrás de un gateway nginx, con un esquema y un rol de Postgres por servicio (migración F0–F6 hecha). La dockerización y el despliegue en Kubernetes (k3d) quedan para el final del proyecto; el plan está en [docs/DESPLIEGUE.md](docs/DESPLIEGUE.md).
