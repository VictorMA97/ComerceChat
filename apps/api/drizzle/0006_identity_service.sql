-- MS F5: identity es un servicio aparte con sus propias migraciones (services/identity), que crean el
-- esquema identity con sus tablas, su outbox y el trigger de solo inserción de user_consents
-- (ADR-016, ADR-028). Aquí se quita el de la línea base de la API.
-- Corregido a mano: IF EXISTS y CASCADE, como en 0002; `pnpm db:migrate` aplica después las de los
-- servicios, que lo vuelven a crear. Los datos locales anteriores se pierden (no hay producción):
-- `pnpm db:seed` los recrea.
DROP SCHEMA IF EXISTS "identity" CASCADE;--> statement-breakpoint
-- Añadido a mano: la función de solo inserción de platform ya no la usa ninguna tabla de la API
-- (audit_logs se fue en 0004 y user_consents en esta). Cada servicio tiene la suya.
DROP FUNCTION IF EXISTS "platform"."forbid_append_only_mutation"();
