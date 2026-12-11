-- Corregido a mano (MIGRACION §3.4): el esquema "audit" no se crea aquí. Lo crea `pnpm db:migrate`
-- con el administrador (tools/db, roles.ts), con el rol del servicio como dueño; el rol no tiene
-- permiso para crear esquemas.
CREATE TABLE "audit"."audit_logs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"actor_type" text NOT NULL,
	"actor_id" text,
	"action" text NOT NULL,
	"entity" text NOT NULL,
	"entity_id" text,
	"before" jsonb,
	"after" jsonb,
	"ip" text,
	"merchant_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "audit_logs_entity_idx" ON "audit"."audit_logs" USING btree ("entity","entity_id");--> statement-breakpoint
CREATE INDEX "audit_logs_merchant_idx" ON "audit"."audit_logs" USING btree ("merchant_id","id");--> statement-breakpoint
-- Añadido a mano (ADR-028): el registro es de solo inserción también en la base de datos. Ni el
-- servicio ni nadie con sus credenciales puede corregir o borrar una entrada. TRUNCATE (el seed
-- local) no dispara triggers de fila; en producción el rol del servicio no tiene ese permiso. La
-- función es del esquema audit: la de platform (identity.user_consents) es de la API.
CREATE FUNCTION "audit"."forbid_append_only_mutation"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'La tabla %.% es de solo inserción (%)', TG_TABLE_SCHEMA, TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$;--> statement-breakpoint
CREATE TRIGGER "audit_logs_append_only" BEFORE UPDATE OR DELETE ON "audit"."audit_logs"
  FOR EACH ROW EXECUTE FUNCTION "audit"."forbid_append_only_mutation"();
