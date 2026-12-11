# ROADMAP: hoja de ruta de desarrollo de ComerceChat

> **Estado:** v0.3 (19-oct-2026). Solo contenido técnico. El mes 0 es el inicio del desarrollo del MVP.
>
> **Documentos relacionados:**
> - Requisitos en [SPEC.md](SPEC.md).
> - Arquitectura en [ARCHITECTURE.md](ARCHITECTURE.md).
> - Decisiones en [DECISIONS.md](DECISIONS.md).
> - Guía de demo en [DEMO.md](DEMO.md).
>
> Las duraciones son orientativas **[HIPÓTESIS]**.

---

## 1. Fases

| Fase | Entregables técnicos | Criterio técnico de salida |
|---|---|---|
| **Semanas 1–4** · PoC local (ADR-017) | Hitos **P1–P4** (§2): monorepo, simuladores de PSP y de caja, web QR, dividir cuenta, puntos, cupones, panel básico | Criterios 1–5 de [SPEC §3.3](SPEC.md#poc) ✅ |
| **0–3 meses** · MVP base | Hitos **M0, MS y M1**: CI completa, migración a microservicios (ADR-029), PSP real (D-01), web QR con importe manual, panel mínimo | Un pago en el modo en vivo del PSP se liquida con la comisión de plataforma descontada y la conciliación cuadra; D-01 y D-02 cerradas |
| **3–6 meses** · MVP completo | Hitos **M2–M5**: integración con el software de caja, dividir cuenta y propinas, puntos y cupones, CRM y analítica, endurecimiento y pentest | Pentest sin hallazgos críticos abiertos; NFR-01 y NFR-04 cumplidos; 2 semanas en producción sin incidentes de severidad 1 |
| **6–12 meses** · Ampliación | **App nativa** (Expo); campañas por WhatsApp; **2.ª integración** con software de caja; **Tap to Pay**; **carta multiidioma + Alipay+/WeChat Pay vía PSP** (ADR-014); App Clip / Instant App (evaluar); segundo PSP preparado | Segundo PSP y segunda caja funcionando detrás de `PaymentProvider` y `PosConnector` sin cambios en el dominio; app publicada en las tiendas |
| **12–24 meses** · Escala | **Coalición de puntos** (tras opinión legal, ADR-005); descubrimiento "Cerca"; motor de campañas; soporte multi-ciudad; almacén de datos (BigQuery o ClickHouse); despliegue blue/green | Despliegue blue/green en producción; la analítica se sirve desde el almacén de datos sin consultas a la BD principal |
| **24–36 meses** · Plataforma | API pública y webhooks salientes; reservas y pedidos para llevar; certificación ISO 27001 / SOC 2; adaptación a licencia de entidad de pago si se decide operar con licencia propia | API pública versionada con entorno de pruebas (*sandbox*); certificación obtenida |

<a id="poc"></a>
## 2. PoC local (semanas 1–4)

Alcance en [SPEC §3.3](SPEC.md#poc) y arquitectura en [ARCHITECTURE §16](ARCHITECTURE.md#poc-local). La PoC no depende de proveedores externos: el PSP, el software de caja y el envío de códigos se simulan (ADR-018).

### P1: base local (semana 1) · ✅ completado el 17-oct-2026
- Monorepo (pnpm + Turborepo), docker compose (Postgres+PostGIS, Redis, Mailpit), `pnpm poc:up` (desde el 13-nov-2026, sin Docker: `pnpm poc:infra`).
- Cerrar **D-06** (ORM) → Drizzle, [ADR-019](DECISIONS.md#adr-019). Primeras migraciones: `merchants`, `merchant_users`, `merchant_locations`, `tables`, `qr_codes`, `users`, `user_consents`, `audit_logs`, `outbox_events`.
- NestJS base con OpenAPI/Swagger, autenticación local de comercio (`AuthProvider` local), módulos `merchants`, `venues` y `qr`.
- Script de datos de prueba (§16.4 de ARCHITECTURE).
- CI mínima: lint + tests.
- **Hecho cuando:** `pnpm poc:up` levanta todo desde cero y el panel lista las mesas del comercio de prueba con sus QR.

### P2: QR, cuenta y pago simulado (semana 2) · ✅ completado el 18-oct-2026
- `FakePosConnector` + página `/pos-simulator`.
- Web QR: cabecera de identidad, cuenta de la mesa, propina.
- `FakePaymentProvider` con página de pago simulada y webhooks firmados.
- Tablas `payments`, `transactions` y `psp_webhook_events`; worker BullMQ; justificante.
- Registro del pago en el simulador de caja.
- **Hecho cuando:** desde un móvil en la misma wifi se paga una mesa y el simulador de caja la marca como pagada.
- **Resultado:** verificado en un iPhone simulado contra la app local (cuenta → propina 10 % → 3DS → justificante → cuenta cerrada en el simulador) y con tests E2E (webhook ×10 → un solo cobro; tarjeta rechazada; caja caída). Desde un móvil real se prueba con el túnel (`pnpm poc:tunnel`), no por wifi: en WSL2 la red local no llega. Decisiones de implementación en [ADR-021](DECISIONS.md#adr-021).

### P3: dividir la cuenta, tiempo real e idempotencia (semana 3) · ✅ completado el 18-oct-2026
- `order_allocations`, dividir a partes iguales, por artículos o por importe.
- SSE por mesa; vista del camarero en el panel.
- Modo caos del PSP simulado; QR dinámico de cobro (generado desde la caja para cada mesa, ADR-023).
- Tests de concurrencia y de idempotencia (criterios 2 y 3).
- **Hecho cuando:** 4 móviles pagan la misma mesa a la vez sin pagar dos veces ninguna parte, y el panel se actualiza en < 3 s.
- **Resultado:** verificado a través del túnel con 4 iPhones simulados sobre la Mesa 2 (65,60 €): dos piden el mismo plato a la vez y solo uno lo consigue; los otros pagan a partes iguales y por importe; un 5.º móvil y la **Sala** del panel se actualizan solos. La caja recibió exactamente 65,60 € en 4 pagos sin duplicados y la Sala mostró «Pagada» **0,6 s** después del último pago. Cobro con QR desde la caja («Cobrar con QR» en cada mesa del simulador, [ADR-023](DECISIONS.md#adr-023)): «Cobrado» en 0,8 s y la cuenta de la mesa cerrada. Tests E2E con el modo caos (webhooks retrasados y duplicados) estables en ejecuciones repetidas. Decisiones en [ADR-022](DECISIONS.md#adr-022).

### P4: usuarios, puntos, cupones y panel (semana 4) · ✅ completado el 19-oct-2026
- Registro tras el pago con OTP por consola y consentimientos.
- Registro de puntos, recompensa → cupón, una plantilla de promoción, canje atómico.
- Panel de analítica básico (FR-ANA-01 reducido).
- Test E2E con Playwright del recorrido completo; test de 100 canjes paralelos.
- Guía de demo ([DEMO.md](DEMO.md)).
- (Opcional) `StripeConnectProvider` en modo de pruebas con túnel.
- **Hecho cuando:** se cumplen los criterios 1–5 de SPEC §3.3.
- **Resultado:** criterios 1–5 cumplidos.
  - **Criterio 1:** 0,9–2,7 s del escaneo al pago (`pnpm e2e`, Playwright).
  - **Criterio 2:** P3.
  - **Criterio 3:** webhook ×10 → 1 cobro y 1 sola entrada de puntos (`loyalty-coupons.e2e-spec.ts`).
  - **Criterio 4:** 100 peticiones paralelas sobre el mismo cupón → 1 canje.
  - **Criterio 5:** 0,3–1,8 s hasta «Pagada» en la sala.
  - **Guía de demo:** [DEMO.md](DEMO.md).
  - **Pendiente:** el opcional de Stripe en modo de pruebas.
  - Decisiones de implementación en [ADR-024](DECISIONS.md#adr-024).

## 3. Hitos técnicos del MVP (meses 0–6)

Cada hito termina con una demostración en staging y una lista de requisitos de SPEC cubiertos. **Parten del código de la PoC**: los simuladores se mantienen como dobles de prueba.

<a id="m0"></a>
### M0: de la PoC a un entorno desplegado (semanas 1–2 tras la PoC)
- ~~Terraform para staging en AWS, despliegue en ECS.~~ *Sustituido por [ADR-030](DECISIONS.md#adr-030): el despliegue es en Kubernetes local (k3d) y llega con la fase final del proyecto, después del hito [MS](#ms). La nube queda en [D-07](DECISIONS.md#d-07).*
- CI completa (Semgrep, gitleaks, Dependabot).
- Doble factor para comercios, módulo `audit` completo, outbox → SQS.
- Observabilidad mínima (Sentry + OpenTelemetry).
- Prueba técnica para cerrar **D-03** (autenticación definitiva).
- Modelado de amenazas STRIDE del flujo de pago.
- **Hecho cuando:** un comercio de pruebas se registra con doble factor y crea un local con mesas en el despliegue en k3d (antes: «en staging», [ADR-030](DECISIONS.md#adr-030)).
- **Progreso (19-oct-2026):**
  - ✅ Registro del comercio, doble factor TOTP obligatorio para OWNER y MANAGER con códigos de recuperación, y alta de locales y mesas con QR desde el panel ([ADR-025](DECISIONS.md#adr-025)). La condición de «hecho» se cumple **en local**: test E2E de la API (`merchant-onboarding`) y recorrido en navegador (`e2e/tests/alta-comercio.spec.ts`).
  - ✅ CI: Gitleaks y Semgrep en el workflow; Dependabot (`.github/dependabot.yml`).
  - ✅ Outbox → SQS: colas de trabajo con `QUEUE_DRIVER=sqs`, reintentos con espera creciente y DLQ; probado contra ElasticMQ en local y en CI ([ADR-026](DECISIONS.md#adr-026)).
  - ✅ OpenTelemetry: trazas de HTTP, Postgres, Redis y cada trabajo de cola, con redacción de tokens; Jaeger opcional en local ([ADR-027](DECISIONS.md#adr-027)).
  - ✅ Auditoría: solo inserción forzada en la base de datos (también `user_consents`), entradas ligadas al comercio y registro de actividad para el OWNER ([ADR-028](DECISIONS.md#adr-028)). El visor del backoffice (FR-ADM-05) sigue en M5.
  - ✅ Modelado de amenazas STRIDE del flujo de pago ([STRIDE.md](STRIDE.md)).
  - ⏳ Pendiente: Sentry (requiere cuenta; se conectará a las trazas de OpenTelemetry) y prueba técnica de D-03. El despliegue en k3d llega con la fase final del proyecto (después de MS). ~~Terraform y despliegue en ECS (requiere cuenta de AWS)~~ *sustituido por [ADR-030](DECISIONS.md#adr-030) (12-nov-2026).*

<a id="ms"></a>
### MS: migración a microservicios (antes de M1)
- **Motivo:** [ADR-029](DECISIONS.md#adr-029) (portfolio y base para experimentos DevOps) y [ADR-030](DECISIONS.md#adr-030) (nginx como gateway; Kubernetes local con k3d en la fase final del proyecto). Plan completo en [MIGRACION.md](MIGRACION.md).
- **El trabajo funcional se para** mientras dura. No añade requisitos de SPEC: el comportamiento visible no cambia.
- **Fases:**
  - F0 decisión y documentación;
  - F1 fronteras dentro del monolito;
  - F2 paquetes compartidos y gateway;
  - F3 simuladores;
  - F4 `realtime`, `audit` y `analytics`;
  - F5 `identity` y `merchant-venues`;
  - F6 `loyalty` y `table-payments`.
- La dockerización y Kubernetes local con k3d (antes F7) quedan para la [fase final](MIGRACION.md#fase-final) del proyecto (13-nov-2026). Plan, CI ([ADR-031](DECISIONS.md#adr-031)) y sub-pasos D1–D6 en [DESPLIEGUE.md](DESPLIEGUE.md).
- **Al terminar cada fase:** `pnpm lint`, `typecheck`, `test:unit`, `test:integration` y `pnpm e2e` en verde, y los criterios 2–4 de [SPEC §3.3](SPEC.md#poc) (pagadores simultáneos, webhook ×10, 100 canjes paralelos).
- **Hecho cuando:** `apps/api` ya no existe, `pnpm e2e` pasa contra el gateway con todos los servicios arrancados en local y se cumple la condición de «hecho» de M0 en local. En k3d se comprueba en la fase final.
- **Progreso:**
  - ✅ F0 (12-nov-2026): ADR-029, ADR-030 y D-07; documentación actualizada.
  - ✅ F6 (11-dic-2026, revisada): `loyalty` como servicio aparte y `apps/api` convertida en `services/table-payments`; un rol de Postgres por servicio, seed en `tools/db`, dependency-cruiser entre servicios y los criterios 2–4 como pruebas de sistema contra el gateway (`e2e/system`), dentro de `pnpm e2e`. Con esto se cumple la condición de «hecho» de MS en local.
  - ✅ F5 (11-dic-2026): `identity` y `merchant-venues` como servicios aparte, con su esquema, su outbox y sus migraciones. La API valida las sesiones y consulta comercios, locales, mesas y QR por HTTP.
  - ✅ F4 (11-dic-2026): `realtime`, `audit` y `analytics` como servicios aparte (`services/*`), con su esquema y sus migraciones, detrás del gateway.
  - ✅ F3 (13-nov-2026): el PSP y el software de caja simulados como servicios aparte (`services/fake-psp`, `services/fake-pos`), con las primeras rutas internas entre servicios.
  - ✅ F2 (13-nov-2026): paquetes compartidos (`service-kit`, `auth-client`, `contracts`, `pos-connectors`) y gateway nginx en `:4000`, con la API en `:4100` (desde F6, cada servicio en su puerto, `:4101`–`:4109`).
  - ✅ F1 (12-nov-2026): fronteras dentro del monolito.
    - dependency-cruiser con 0 violaciones;
    - fachadas públicas por contexto;
    - eventos versionados con una cola por consumidor;
    - auditoría por outbox;
    - un esquema de Postgres por contexto sin claves foráneas entre ellos;
    - traza de punta a punta.
    Detalle en [MIGRACION.md §4](MIGRACION.md#4-fases).

### M1: QR y pago con importe manual (semanas 3–7)
- **Requiere D-01 (PSP) cerrada.** Parte de lo que la PoC ya tiene (QR, web QR, webhooks, propina, justificante); el trabajo principal es el adaptador real del PSP y su alta de comercios.
- `PaymentProvider` (una implementación) + alta del comercio en el flujo alojado del PSP (FR-MER-02).
- Módulo `qr`: estáticos de mesa y mostrador, dinámicos, revocación y PDF (FR-QR-01…06).
- Web QR: cabecera de identidad, importe introducido por el STAFF (`ManualPosConnector`), propina, pago (tarjeta, Apple Pay, Google Pay, Bizum si está disponible), justificante (FR-PAY-01, 03–06, 10–11).
- Webhooks idempotentes, `transactions`, conciliación diaria (ADR-015).
- Reembolsos (solo OWNER) y gestión básica de disputas (FR-PAY-07/08).
- Vista del camarero con el estado de las mesas (FR-MER-08).
- **Hecho cuando:** un pago real (en el modo en vivo del PSP) en un local socio llega al IBAN del comercio con la comisión de plataforma descontada, y la conciliación cuadra.
- **→ Piloto en 3–5 locales** (fin de la fase 0–3).

### M2: integración con el software de caja, dividir cuenta y pedido (semanas 7–12)
- **Requiere D-02 cerrada.** Dividir la cuenta y el tiempo real ya existen desde la PoC (P3); el trabajo principal es el adaptador real del software de caja y el pedido desde la mesa.
- `PosConnector` + adaptador del primer software de caja: leer la cuenta, la carta, enviar pedidos, registrar pagos y emparejar mesas (FR-POS-01…06).
- Cuenta en tiempo real (SSE), `order_allocations`, dividir a partes iguales, por artículos o por importe (FR-ORD-01, FR-PAY-02).
- Pedido desde la mesa con estados (FR-ORD-02…04).
- Modo degradado automático cuando el software de caja cae.
- **Hecho cuando:** 4 comensales pagan la misma mesa en paralelo sin pagar dos veces ninguna parte, y el software de caja cierra la mesa.

### M3: usuarios, puntos y cupones (semanas 10–15)
- Autenticación de usuarios: OTP, passkeys, Apple/Google; consentimientos (FR-USR-*, ADR-013, ADR-016).
- Reclamar puntos tras el pago como invitado (FR-USR-02).
- Fidelización: programas, registro de solo-inserción, PENDING→AVAILABLE, recompensas, anulación por reembolsos y disputas (FR-LOY-*).
- Cupones y promociones con plantillas; reserva y canje atómicos (FR-CPN-01…06).
- Pase de Wallet (FR-USR-06).
- Valoraciones (FR-REV-*).
- **Hecho cuando:** las pruebas de concurrencia sobre canjes y puntos pasan (100 peticiones paralelas sobre el mismo cupón → exactamente 1 canje).

### M4: panel con CRM, analítica y notificaciones (semanas 13–18)
- CRM: clientes con consentimiento, segmentos, ficha, exportación CSV, alertas (FR-CRM-*).
- Analítica del comercio: panel de inicio, pagos y conciliación, propinas, promociones (FR-ANA-*, FR-CPN-07).
- Notificaciones: push, email, OTP por WhatsApp; campañas por WhatsApp opcionales (FR-NOT-*; requiere D-04).
- Eventos de producto en PostHog (SPEC §9).
- Backoffice interno (FR-ADM-*) y reglas iniciales del módulo `risk`.

### M5: endurecimiento y lanzamiento del piloto profesional (semanas 18–24)
- Pentest externo y corrección de hallazgos; revisión de la app según MASVS L1.
- Pruebas de carga (objetivo: pico de 50 pagos/s y 2.000 conexiones SSE) y presupuesto de rendimiento de la web QR (NFR-01).
- Auditoría de accesibilidad WCAG 2.1 AA (NFR-04).
- Guías de incidentes, alertas y prueba de restauración de copias de seguridad.
- DPIA, términos y política de privacidad finales.
- **App de usuario v1** (Expo) en TestFlight / beta de Play (FR-APP-*), si hay capacidad. Si no, pasa a la fase 6–12 m.
- **Hecho cuando:** el piloto lleva 2 semanas en producción sin incidentes de severidad 1.

```
Semana:  1    3    5    7    9   11   13   15   17   19   21   23   25   27
PoC      ████████
M0               ████
MS                   ████   (migración a microservicios; desplaza M1–M5 unas 4–5 semanas [HIPÓTESIS])
M1                    ████████
M2                              ██████████
M3                                   ██████████
M4                                        ██████████
M5                                                  ████████████
Demo de la PoC   ▲ (sem. 5–6)
Piloto (M1)                    ▲ (sem. 11–12)
Piloto (MVP completo)                                          ▲ (sem. 24–28)
(M1 y M2 pueden acortarse porque parten de la PoC; el calendario es conservador)
```

## 4. Dependencias críticas y riesgos de calendario

| Dependencia | Bloquea | Mitigación |
|---|---|---|
| Contrato con el PSP y alta como plataforma (D-01) | M1 | Desarrollar con el modo de pruebas del PSP mientras se cierra el contrato |
| Acceso a la API del software de caja (D-02) | M2 | Pedir pronto el entorno de pruebas del fabricante; mantener `ManualPosConnector` como alternativa |
| Opinión legal (flujo de fondos, puntos, GDPR) | Piloto en vivo | Encargarla en la semana 2 |
| Bizum disponible en el PSP elegido | Método de pago | Se lanza solo con tarjeta, Apple Pay y Google Pay si no está |
| Aprobación de plantillas de WhatsApp por Meta | Campañas en M4 | Push y email como alternativa |
| Revisión de la app en las tiendas | App v1 | Lanzamiento con la web QR, que no depende de las tiendas |
