-- MS F4: audit es un servicio aparte con sus propias migraciones (services/audit), que crean el
-- esquema audit con su tabla y su trigger de solo inserción (ADR-028). Aquí se quita el de la línea
-- base de la API.
-- Corregido a mano: IF EXISTS y CASCADE, como en 0002; `pnpm db:migrate` aplica después las de los
-- servicios, que lo vuelven a crear. Las entradas locales anteriores se pierden (no hay producción).
DROP SCHEMA IF EXISTS "audit" CASCADE;
