-- MS F5: merchant-venues es un servicio aparte con sus propias migraciones (services/merchant-venues),
-- que crean el esquema venues con sus tablas y su outbox. Aquí se quita el de la línea base de la API.
-- Corregido a mano: IF EXISTS y CASCADE, como en 0002; `pnpm db:migrate` aplica después las de los
-- servicios, que lo vuelven a crear. Los datos locales anteriores se pierden (no hay producción):
-- `pnpm db:seed` los recrea. La extensión PostGIS se queda: es de la base de datos, no del esquema.
DROP SCHEMA IF EXISTS "venues" CASCADE;
