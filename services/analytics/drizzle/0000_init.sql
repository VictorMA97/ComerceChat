-- Corregido a mano (MIGRACION §3.4): el esquema "analytics" no se crea aquí. Lo crea `pnpm db:migrate`
-- con el administrador (tools/db, roles.ts), con el rol del servicio como dueño; el rol no tiene
-- permiso para crear esquemas.
CREATE TABLE "analytics"."payment_facts" (
	"payment_id" uuid PRIMARY KEY NOT NULL,
	"merchant_id" uuid NOT NULL,
	"user_id" uuid,
	"amount_cents" bigint NOT NULL,
	"discount_cents" bigint NOT NULL,
	"tip_cents" bigint NOT NULL,
	"captured_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "payment_facts_merchant_captured_idx" ON "analytics"."payment_facts" USING btree ("merchant_id","captured_at");