-- MS F6: loyalty es un servicio aparte con sus propias migraciones (services/loyalty), que crean el
-- esquema loyalty con sus tablas, su outbox y sus Idempotency-Key. Aquí se quita el de la línea base
-- de la API. Corregido a mano: IF EXISTS y CASCADE, como en 0002; `pnpm db:migrate` aplica después
-- las de los servicios, que lo vuelven a crear. Los datos locales anteriores se pierden (no hay
-- producción): `pnpm db:seed` los recrea.
DROP SCHEMA IF EXISTS "loyalty" CASCADE;
