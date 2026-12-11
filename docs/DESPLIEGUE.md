# DESPLIEGUE: imágenes Docker, Kubernetes local con k3d y CI

> **Estado:** v0.1 (11-dic-2026). Plan de la [fase final](MIGRACION.md#fase-final) del proyecto; **no hay nada implementado aún**. Decisiones en [ADR-030](DECISIONS.md#adr-030) (k3d y nginx) y [ADR-031](DECISIONS.md#adr-031) (CI con imágenes y e2e en k3d). Lo que aquí se marca `[HIPÓTESIS]` o «a comprobar» se confirma en el sub-paso que lo implementa y se actualiza en este documento.

## 1. Alcance y criterio de «hecho»

Entra:
- una imagen por servicio (9), por app Next (2) y el gateway con la imagen oficial de nginx;
- un clúster k3d con su registro de imágenes;
- manifiestos Kustomize (`base` + overlay `local`) con la infraestructura dentro del clúster;
- los comandos `pnpm k8s:up`, `pnpm k8s:seed`, `pnpm k8s:down` y `pnpm k8s:e2e`;
- dos jobs nuevos en la CI de GitHub Actions: construir las imágenes en cada PR y pasar `pnpm e2e` contra k3d en `master`.

No entra (son recomendaciones, [MIGRACION §9](MIGRACION.md#recomendaciones-devops)): publicar imágenes en un registro externo, GitOps, Ingress con TLS, malla de servicios, `NetworkPolicy`, HPA, Prometheus/Grafana, la nube ([D-07](DECISIONS.md#d-07)).

**Hecho cuando** (el de la fase final en [MIGRACION](MIGRACION.md#fase-final) y la condición de M0 en [ROADMAP](ROADMAP.md)):
1. `pnpm k8s:up` crea el clúster desde cero y deja todo en marcha;
2. `pnpm k8s:e2e` pasa contra k3d (recorrido en navegador y pruebas de sistema de los criterios de dinero), y con ello un comercio de pruebas se registra con doble factor y crea un local con mesas en k3d;
3. el job `e2e-k3d` de la CI pasa en `master`.

`pnpm dev` y `pnpm poc:infra` siguen siendo la forma de desarrollar; k3d es el entorno de despliegue (ADR-030).

## 2. Requisitos de la máquina

| Herramienta | Para qué | Cómo se obtiene |
|---|---|---|
| Docker Engine (en WSL o Docker Desktop con integración WSL) | Construir imágenes; k3d ejecuta los nodos como contenedores | La instala el usuario: es requisito, no lo instala ningún script |
| k3d | Crear y borrar el clúster y su registro | `pnpm poc:infra install` lo descarga en `.tools/` con versión fijada `[HIPÓTESIS]` |
| kubectl | Aplicar manifiestos (`kubectl apply -k`), esperar y `port-forward` | Igual que k3d |

Versiones: se fijan en el sub-paso D2 (las mismas en local y en CI). `pnpm k8s:up` comprueba que Docker responde y que k3d y kubectl están, y si no, dice qué falta.

Memoria: 9 servicios + 7 workers + 2 apps + gateway + infraestructura. El consumo real se mide en D3 y se apunta aquí; si no cabe en la memoria por defecto de WSL, se documenta el ajuste de `.wslconfig` `[INCIERTO]`.

## 3. Imágenes

### 3.1 Servicios NestJS: un Dockerfile común

`deploy/docker/service.Dockerfile`, multietapa, con `ARG SERVICE` (nombre del paquete, por ejemplo `@comercechat/identity`) y `ARG SERVICE_DIR` (`services/identity`):

| Etapa | Qué hace |
|---|---|
| `prune` | `turbo prune <paquete> --docker`: deja solo el servicio, sus paquetes `workspace:` y un lockfile recortado |
| `deps` | `pnpm install --frozen-lockfile` solo con los `package.json` (capa cacheable) |
| `build` | Copia el código recortado y ejecuta `turbo run build --filter=<paquete>` (compila también `service-kit`, `contracts`, etc.) |
| `deploy` | `pnpm deploy --filter=<paquete> --prod /out`: dependencias de producción sin enlaces al monorepo |
| `runtime` | `node:22-slim` (la versión de `.nvmrc`), usuario sin privilegios, `/out` + `dist/` + `drizzle/`; `CMD ["node", "dist/main.js"]` |

- La misma imagen sirve para el `Deployment` HTTP, el worker (`PROCESS_ROLE=worker`) y el `Job` de migración (otro comando).
- **Migración dentro de la imagen:** hoy `db:migrate` es `tsx src/db/migrate.ts` y `tsx` es de desarrollo. El `Job` ejecutará `node dist/db/migrate.js`; hay que comprobar que `nest build` lo compila y que la carpeta `drizzle/` va en la imagen (a comprobar en D1).
- Sin `.env.local` dentro de la imagen: toda la configuración llega por variables de entorno (§5.4). `.dockerignore` excluye `.env*`, `.data/`, `.tools/`, `node_modules`, `dist` y `.turbo`.

### 3.2 Apps Next: `deploy/docker/next.Dockerfile`

- Mismas etapas `prune`/`deps`/`build`, con `ARG APP` (`@comercechat/web-qr` o `@comercechat/merchant-panel`).
- `output: 'standalone'` en `next.config.ts` y, como es un monorepo, `outputFileTracingRoot` en la raíz `[HIPÓTESIS]` (consultar `node_modules/next/dist/docs/` antes de tocarlo, CLAUDE.md). La imagen final lleva `.next/standalone`, `.next/static` y `public/`.
- `next.config.ts` carga `.env.local` solo si existe: en el contenedor no existe y las variables llegan del `ConfigMap`/`Secret`. No hay variables `NEXT_PUBLIC_*` `[HECHO]`, así que la imagen no depende del entorno en el build.
- `next start` fija `NODE_ENV=production` en las apps: la cabecera HSTS se envía, pero el navegador la ignora sobre HTTP en `localhost`. Comprobar en D3 que nada más cambia con `production` en las apps.

### 3.3 Gateway

Imagen oficial `nginx` (versión fijada). La plantilla `deploy/gateway/default.conf.template` se monta desde un `ConfigMap` en `/etc/nginx/templates/`, donde la imagen oficial sustituye las variables de entorno al arrancar: `GATEWAY_LISTEN=8080` y `IDENTITY_URL`, `MERCHANT_VENUES_URL`, `TABLE_PAYMENTS_URL`, `LOYALTY_URL`, `REALTIME_URL`, `AUDIT_URL`, `ANALYTICS_URL` apuntando a los `Service` del clúster. Es la misma plantilla que usa `pnpm poc:infra` (ADR-030). Comprobar en D3 que la sustitución no toca las variables propias de nginx (`$host`, `$remote_addr`…).

### 3.4 Nombres y etiquetas

- Imagen: `<registro>/comercechat/<nombre>:<sha corto de git>` (`identity`, `merchant-venues`, …, `web-qr`, `merchant-panel`). Con cambios sin commit, `pnpm k8s:up` añade `-dirty` al sha.
- En local, el registro es el de k3d (`comercechat-registry`, puerto fijado en `cluster.yaml`). En CI las imágenes se construyen pero no se publican fuera del runner (ADR-031).
- El overlay fija la etiqueta con `images:` de Kustomize; `pnpm k8s:up` la escribe antes de aplicar.

## 4. Clúster k3d

`deploy/k3d/cluster.yaml` (configuración declarativa de k3d):
- nombre `comercechat`, un servidor y ningún agente;
- registro propio de k3d (`comercechat-registry`);
- Traefik desactivado (`--disable=traefik`): el gateway es nginx (ADR-030);
- puertos del balanceador de k3d en `127.0.0.1`: `3000` → `web-qr` y `3001` → `merchant-panel`. **La API no se publica** (ADR-021): para las pruebas de sistema se usa `kubectl port-forward` (§7).

Como `pnpm dev` usa los mismos puertos 3000/3001 (y `pnpm poc:infra` el 4000 del gateway), no se pueden tener los dos entornos a la vez. `pnpm k8s:up` lo comprueba y avisa (`pnpm poc:stop` y `pnpm poc:infra stop`).

## 5. Manifiestos (`deploy/k8s`)

### 5.1 Estructura

```
deploy/k8s/
  base/
    kustomization.yaml
    gateway/          Deployment nginx + Service ClusterIP + ConfigMap con la plantilla
    apps/             web-qr y merchant-panel: Deployment + Service LoadBalancer
    services/<servicio>/
      deployment.yaml          HTTP (PROCESS_ROLE=http)
      deployment-worker.yaml   solo si tiene workers (tabla 5.2)
      service.yaml             ClusterIP en su puerto
      migrate-job.yaml         node dist/db/migrate.js con su rol
    db-roles-job.yaml          roles y esquemas con el administrador (tools/db)
  overlays/local/
    kustomization.yaml         namespace comercechat, imágenes, ConfigMap/Secret generados
    infra/                     postgres (StatefulSet + PVC), redis, elasticmq, mailpit
```

### 5.2 Qué se despliega por servicio

| Servicio | Puerto | `Deployment` HTTP | `Deployment` worker | Qué hace el worker | `Job` de migración |
|---|---|---|---|---|---|
| identity | 4101 | sí | sí | relé del outbox | sí |
| merchant-venues | 4102 | sí | sí | relé del outbox | sí |
| table-payments | 4103 | sí | sí | relé del outbox, eventos del PSP (`psp-events`), mantenimiento periódico, consumidor `domain-events-table-payments` | sí |
| loyalty | 4104 | sí | sí | relé del outbox, tareas periódicas, consumidor `domain-events-loyalty` | sí |
| realtime | 4105 | sí | no (la suscripción a Redis sirve el SSE del propio proceso) | — | no (no usa Postgres; su `/v1/health` es propio) |
| audit | 4106 | sí (`/v1/merchant/audit`) | sí | consumidor `domain-events-audit` | sí |
| analytics | 4107 | sí (`/v1/merchant/analytics`) | sí | consumidor `domain-events-analytics` | sí |
| fake-psp | 4108 | sí | sí | envío de webhooks firmados (`fake-psp-webhooks`) | sí |
| fake-pos | 4109 | sí | no | — | sí |

Fuente `[HECHO]` (11-dic-2026): `OutboxModule`, `registerWorker`, `schedule` y `DomainEventsConsumer` en `services/*/src`. El relé del outbox solo corre si `PROCESS_ROLE` ≠ `http` y usa `FOR UPDATE SKIP LOCKED`, así que varias réplicas del worker no publican dos veces el mismo evento. En el overlay local, una réplica de todo.

### 5.3 Sondas

- `Deployment` HTTP: *readiness* `GET /v1/health` (devuelve 503 si Postgres o Redis no responden) y *liveness* por TCP al puerto, para no reiniciar pods cuando cae la base de datos.
- Worker: sin puerto, sin sondas en esta fase; Kubernetes lo reinicia si el proceso termina. Una sonda propia del worker queda como mejora.
- Apps Next: *readiness* `GET /` `[HIPÓTESIS]`.
- `terminationGracePeriodSeconds` suficiente para que `startService` vacíe trazas y cierre conexiones (SIGTERM).

### 5.4 Configuración y secretos

- `scripts/k8s-env.mjs` lee `.env.local` y genera dos ficheros ignorados por git en `deploy/k8s/overlays/local/generated/`: `config.env` (no secretos) y `secrets.env` (claves de `pnpm poc:keys`, contraseñas y las `*_DATABASE_URL`). El overlay los convierte con `configMapGenerator` y `secretGenerator` (ADR-030).
- Se usan **los mismos secretos que en local**, así `pnpm k8s:seed` (que corre en el host) cifra y firma igual que los servicios del clúster.
- El script reescribe lo que en el clúster es distinto:

| Variable | En el clúster |
|---|---|
| `DATABASE_URL` y `*_DATABASE_URL` | host `postgres` |
| `REDIS_URL` | `redis://redis:6379` |
| `SQS_ENDPOINT` | `http://elasticmq:9324` |
| `SMTP_URL` (identity, Mailpit) | `smtp://mailpit:1025` |
| `*_INTERNAL_URL` | `http://<servicio>:<puerto>` de todas las que use algún servicio; fuera de producción valen localhost por defecto, que en un pod no sirve |
| `FAKE_*_URL`, `API_BASE_URL` | los `Service` correspondientes; `API_BASE_URL` → `http://gateway:8080` |
| `WEB_QR_BASE_URL` | `http://localhost:3000` (el puerto publicado) |
| `QUEUE_DRIVER` / `SQS_CREATE_QUEUES` | `sqs` / `on`: ElasticMQ va en el clúster (ADR-030) y así se prueba el transporte de SQS |
| `NODE_ENV` | `development`: el overlay usa simuladores y no es producción (ADR-030) |
| `PROCESS_ROLE` | lo fija cada `Deployment` (`http` o `worker`), no el `ConfigMap` |
| `TELEMETRY` | `off` (Jaeger en el clúster queda fuera, §1) |

### 5.5 Infraestructura del overlay local

| Pieza | Recurso | Imagen |
|---|---|---|
| Postgres + PostGIS 16 | `StatefulSet` + PVC (`local-path` de k3s) + `Service` | `postgis/postgis:16-3.4` (la de la CI) |
| Redis 7 | `Deployment` + `Service` | `redis:7-alpine` |
| ElasticMQ | `Deployment` + `Service` | `softwaremill/elasticmq-native` (la versión de la CI) |
| Mailpit | `Deployment` + `Service` (SMTP y web, sin publicar) | `axllent/mailpit` |

### 5.6 Orden de arranque y migraciones

Kustomize no ordena recursos, así que `pnpm k8s:up` aplica por pasos y espera con `kubectl wait`:
1. infraestructura → Postgres listo;
2. `Job` de roles (`tools/db`, con el administrador): crea roles `cc_<esquema>` y esquemas;
3. `Job` de migración de cada servicio, con su rol (`migrateSchema`, como `pnpm db:migrate`);
4. `Deployment` de servicios, gateway y apps → `rollout status`.

Los `Job` son inmutables: cada `pnpm k8s:up` borra los anteriores antes de crearlos. Las migraciones deben seguir siendo compatibles hacia atrás (*expand/contract*, ARCHITECTURE §14).

El `Job` de roles necesita una imagen con `tools/db`, que hoy no compila a `dist` (sus scripts usan `tsx`) `[HECHO]`. En D3 se decide entre añadirle un `build` y construirla con `service.Dockerfile`, o una imagen con `tsx` solo para ese `Job` `[INCIERTO]`.

## 6. Comandos

| Comando | Qué hace |
|---|---|
| `pnpm k8s:up` | Comprueba requisitos y puertos; crea el clúster si no existe; construye las imágenes y las sube al registro de k3d; genera `config.env`/`secrets.env`; aplica por pasos (§5.6) y espera |
| `pnpm k8s:seed` | Abre `kubectl port-forward` a Postgres en `127.0.0.1:15432` (no choca con el 5432 de `poc:infra`), ejecuta `pnpm db:seed` con `DATABASE_URL` hacia ese puerto y cierra el túnel |
| `pnpm k8s:e2e` | `pnpm e2e` contra k3d (§7) |
| `pnpm k8s:down` | Borra el clúster y su registro (`k3d cluster delete`); con `--keep-registry`, deja el registro para no reconstruir |

Scripts en `scripts/k8s-*.mjs`, como los de `poc:*`. Para ver logs y estado se usa `kubectl -n comercechat …` directamente (se documentan los más útiles en DEMO.md en D6).

## 7. `pnpm e2e` contra k3d

Hoy `pnpm e2e` asume `pnpm dev` `[HECHO]`:
- `playwright.config.ts` arranca `pnpm dev` si `:4000/v1/health` no responde;
- `global-setup.ts` reescribe `WEB_QR_BASE_URL` en `.env.local` (los servicios lo releen cada 2 s fuera de producción) y ejecuta `pnpm db:seed`;
- `e2e/system` llama al gateway en `http://localhost:4000`.

Con `E2E_TARGET=k3d` (lo pone `pnpm k8s:e2e`):
- **Gateway:** en lugar de `pnpm dev`, el `webServer` de Playwright es `kubectl port-forward svc/gateway 4000:8080`, con espera a `/v1/health` y `reuseExistingServer: false`. El gateway sigue sin publicarse (ADR-021); si el 4000 está ocupado (gateway de `poc:infra`), falla diciendo que se pare.
- **Datos:** `global-setup` ejecuta `pnpm k8s:seed` en lugar de `pnpm db:seed` y no toca `.env.local` (`WEB_QR_BASE_URL` ya es `http://localhost:3000` en el `ConfigMap`).
- **Panel y web QR:** las mismas URLs (`localhost:3000`/`3001`), que son los puertos publicados por k3d.
- El límite de 5 altas por hora e IP también aplica: muchas ejecuciones seguidas lo agotan; `pnpm k8s:up` sobre un clúster nuevo empieza con Redis vacío.

## 8. CI (GitHub Actions, [ADR-031](DECISIONS.md#adr-031))

Se añaden dos jobs a `.github/workflows/ci.yml`; `security-sast` y `check` no cambian.

| Job | Cuándo | Qué hace |
|---|---|---|
| `images` | cada PR y `master` | `docker buildx build` de las 11 imágenes (matriz), sin publicar, con caché `type=gha`. Falla si algún Dockerfile no construye |
| `e2e-k3d` | `push` a `master` y `workflow_dispatch` | instala k3d y kubectl (versiones fijadas), `pnpm install`, `pnpm poc:keys`, `pnpm k8s:up`, `e2e:install` y `pnpm k8s:e2e`. Si falla, sube como artefactos `kubectl get pods,events`, los logs de los pods y las trazas de Playwright. Al final, `pnpm k8s:down` |

- `e2e-k3d` no va en cada PR por tiempo `[HIPÓTESIS]`: se mide en D5 y, si cabe, se reconsidera.
- No se publican imágenes en GHCR ni se escanean (Trivy): recomendación de [MIGRACION §9](MIGRACION.md#recomendaciones-devops).
- `timeout-minutes` del job: se fija en D5 con el tiempo medido.

## 9. Sub-pasos

Una rama por sub-paso (o por grupo pequeño), como en la migración. Al terminar cada uno: `pnpm lint`, `pnpm typecheck`, `pnpm test:unit` y, desde D3, `pnpm k8s:up` desde cero.

| Paso | Contenido | Hecho cuando |
|---|---|---|
| D1 | `service.Dockerfile`, `next.Dockerfile`, `.dockerignore`, `output: 'standalone'`, migración ejecutable con `node` | Las 11 imágenes construyen en local; `docker run` de un servicio arranca contra la infraestructura de `poc:infra` (`--network host`) y responde `/v1/health`; las apps sirven la portada |
| D2 | `deploy/k3d/cluster.yaml`, k3d y kubectl en `poc:infra install`, overlay `local` con la infraestructura | `k3d cluster create --config` crea el clúster con registro, sin Traefik; Postgres, Redis, ElasticMQ y Mailpit en marcha |
| D3 | `base` (servicios, workers, `Job`s, gateway, apps), `scripts/k8s-env.mjs`, `pnpm k8s:up` y `k8s:down` | `pnpm k8s:up` desde cero deja todo `Ready`; el panel en `localhost:3001` permite entrar con el OWNER del seed |
| D4 | `pnpm k8s:seed`, `E2E_TARGET=k3d` en `e2e/`, `pnpm k8s:e2e` | `pnpm k8s:e2e` en verde (criterios 1 y 2 de §1) |
| D5 | Jobs `images` y `e2e-k3d` en la CI | Los dos en verde en GitHub (criterio 3) |
| D6 | Documentación | CLAUDE.md (comandos y quitar «no añadas Dockerfiles»), README (requisitos y comandos), ARCHITECTURE §14, ROADMAP (M0 y fase final hechas), MIGRACION, DEMO (k3d y problemas frecuentes) y este documento con lo comprobado |

## 10. Riesgos y puntos a comprobar

| Riesgo | Mitigación |
|---|---|
| `turbo prune` o `pnpm deploy` no resuelven bien algún paquete `workspace:` | Se detecta en D1 al construir; el job `images` lo vigila después |
| Next `standalone` en un monorepo pnpm deja fuera dependencias | `outputFileTracingRoot` y comprobar que la imagen arranca en D1 |
| Falta alguna variable al cambiar hosts (localhost → `Service`) | `k8s-env.mjs` falla si queda algún `localhost` en las variables que reescribe; las comprobaciones zod de cada `config/env.ts` hacen el resto |
| La memoria de WSL no alcanza | Medir en D3; réplicas a 1 y `requests` bajos en el overlay local |
| Puertos ocupados por `pnpm dev`/`poc:infra` | `pnpm k8s:up` y `k8s:e2e` lo comprueban antes |
| El e2e en CI tarda o es inestable | Artefactos de diagnóstico al fallar; solo en `master` y a mano |
