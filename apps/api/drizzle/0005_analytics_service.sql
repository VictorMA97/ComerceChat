-- MS F4: analytics es un servicio aparte con sus propias migraciones (services/analytics), que
-- crean el esquema analytics y su modelo de lectura. Aquí se quita el de la línea base de la API.
-- Corregido a mano: IF EXISTS y CASCADE, como en 0002; `pnpm db:migrate` aplica después las de los
-- servicios y `pnpm db:seed` vuelve a cargar los pagos históricos.
DROP SCHEMA IF EXISTS "analytics" CASCADE;
