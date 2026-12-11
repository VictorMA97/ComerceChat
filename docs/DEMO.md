# DEMO: recorrido manual de la PoC

> Guía técnica para ejecutar a mano el recorrido completo de la PoC ([SPEC §3.3](SPEC.md#poc)) sobre los datos de prueba de `pnpm db:seed`. La versión automatizada es `pnpm e2e` ([ARCHITECTURE §16.6](ARCHITECTURE.md#poc-local)).

## 1. Preparación

1. Arranca el entorno (la primera vez, `pnpm poc:infra install`), o solo `pnpm dev` si la infraestructura ya está en marcha (`pnpm poc:infra status`):
   ```bash
   pnpm poc:up --tunnel
   ```
2. Para partir de datos limpios, ejecuta `pnpm db:seed`. Los códigos de los QR cambian.
3. En el portátil, abre:
   - el panel en http://localhost:3001 (`owner@casapepe.test` / `poc1234`; el código del doble factor lo da `pnpm poc:totp`, ADR-025), con la **Sala** en una pestaña y el **Simulador de caja** en otra;
   - Mailpit en http://localhost:8025, para ver los códigos de un solo uso de números que no sean el de demo.
4. Para usar un móvil real, la web QR tiene que ser accesible a través del túnel (`WEB_QR_BASE_URL`). Por el túnel, la web QR se actualiza por sondeo cada ~3 s, porque el túnel rápido de Cloudflare no admite SSE (ADR-022).
5. Número de demo: `+34600000000`, con código `000000`, sin límite de envíos y solo fuera de producción (ADR-024).

## 2. Recorrido

| # | Acción | Resultado esperado | Qué se ejercita |
|---|---|---|---|
| 1 | Panel → **Sala** | Casa Pepe: mesas 1–3 «Con cuenta», resto «Libre» | `GET /merchant/floor`, estado del TPV simulado |
| 2 | Panel → **Mesas y QR** → escanear el QR de la **Mesa 1** | Cabecera con comercio y mesa, y la cuenta leída del TPV | QR firmado (FR-QR-01/04), `GET /qr/:code/bill` |
| 3 | Propina **10 %** → **Pagar** → en el PSP simulado, **Pagar** | Justificante con cuenta, propina y total | Sesión idempotente, webhook firmado, captura (ADR-015) |
| 4 | Mirar la **Sala** sin recargar | Mesa 1 → «Pagada» en < 3 s (por SSE en local) | Outbox → registro en el TPV → tiempo real (criterio 5) |
| 5 | En el justificante: móvil `600 000 000` → código `000000` → aceptar condiciones → **Guardar mis puntos** | «+33 puntos guardados», saldo y cupón «Vuelve y te invitamos» | Código de un solo uso, consentimientos (REG-07), reclamación (FR-USR-02), cupón de bienvenida |
| 6 | Escanear la **Mesa 2** en dos navegadores: uno paga **Solo mis platos** (el jamón) y el otro **A partes iguales** | Ninguno puede reservar lo que el otro está pagando; la cuenta refleja «Pagando ahora otros comensales» | `order_allocations` con el pedido bloqueado (ADR-022, criterio 2) |
| 7 | Con la sesión del paso 5, pagar con el **cupón de 5 €** | Línea «Cupón −5,00 €», propina sobre lo que paga el comensal, puntos automáticos | Reserva y canje atómico del cupón (FR-CPN-06), puntos por outbox |
| 8 | **Simulador de caja** → **Cobrar con QR** en la Mesa 3 → pagarlo con el móvil | La tarjeta de la mesa pasa a «Cobrado con QR» y la cuenta se cierra | QR dinámico firmado (ADR-023) |
| 9 | **Simulador de caja** → **Simular caída** | La web QR muestra «No podemos consultar la cuenta» | `PosUnavailableError` (FR-POS-06) |
| 10 | Panel → **Analítica** y **Promociones** | Volumen, pagos, propinas, descuentos y clientes identificados; cupones emitidos y canjeados | `GET /merchant/analytics`, `GET /merchant/promotions` |
| 11 | En otra ventana privada, panel → **Registra tu comercio** → escanear el QR con una app de autenticación (o meter la clave a mano) → código → guardar los códigos de recuperación → **Nuevo local** con 4 mesas → **Completar alta (PSP simulado)** → abrir el QR de una mesa → **Actividad** | Panel del comercio nuevo con sus mesas y QR; la web QR muestra la mesa con «No hay ninguna cuenta abierta»; **Actividad** lista registro, doble factor, local y mesas | Registro (FR-MER-01), doble factor TOTP, alta de locales y mesas (FR-MER-03/04), KYB simulado (ADR-025), registro de actividad (ADR-028) |

## 3. Resolución de problemas

| Síntoma | Causa probable | Solución |
|---|---|---|
| El QR no abre en el móvil | La URL del túnel ha cambiado o el túnel no ha registrado la conexión | `pnpm poc:tunnel`; si sigue sin resolver, `pnpm poc:tunnel --stop` y otra vez `pnpm poc:tunnel` (sale una URL nueva) |
| «No hay ninguna cuenta abierta» | La mesa no tiene cuenta en el TPV simulado | Añade platos desde el **Simulador de caja** |
| «Código incorrecto» al entrar al panel | El código ya se usó (no vale dos veces) o el reloj del equipo va desfasado | Espera al siguiente código (`pnpm poc:totp`) y comprueba la hora del sistema |
| «Este comercio no acepta pagos por QR ahora» | Comercio recién registrado, aún en `ONBOARDING` | **Completar alta (PSP simulado)** en **Mesas y QR**; el QR puede tardar hasta 30 s en responder |
| El número de demo ya existe | Se dio de alta en una prueba anterior | `pnpm db:seed` o usa otro número (código en Mailpit) |
| Puertos 3000/3001/4101–4109 ocupados | Procesos huérfanos de un `pnpm dev` anterior | `pnpm poc:stop` |
| La web QR o el panel dan «Servicio no disponible» | El gateway (:4000) está arrancado pero los servicios (:4101–4109) no, o `.env.local` aún tiene `API_PORT` | `pnpm poc:keys` (migra el puerto y añade las conexiones de cada servicio) y `pnpm dev` |
| `pnpm db:migrate` pide `pnpm db:reset` | La base de datos local es anterior a MS F6 (línea base nueva) | `pnpm db:reset` una vez (borra los datos locales y carga el seed) |
| Un servicio no arranca: falta `<SERVICIO>_DATABASE_URL` | `.env.local` anterior a MS F6 (un rol de Postgres por servicio) | `pnpm poc:keys` y `pnpm db:migrate` (crea los roles) |
| «Demasiadas peticiones» al registrar un comercio | Límite de 5 altas por hora e IP (p. ej. tras varios `pnpm e2e` seguidos) | Espera una hora o, solo en local, borra las claves de Redis `cc:throttle:*` (reinicia todos los límites) |
| No responde nada en el :4000 | El gateway nginx no está arrancado | `pnpm poc:infra start` (log en `.data/logs/gateway-error.log`) |
| Postgres o Redis rechazan la conexión, o `poc:infra start` dice que el puerto está ocupado | Otro PostgreSQL o Redis (p. ej. el servicio del sistema) ocupa el 5432/6379 | Para ese servicio (`sudo systemctl disable --now postgresql redis-server`) y vuelve a `pnpm poc:infra start` |
