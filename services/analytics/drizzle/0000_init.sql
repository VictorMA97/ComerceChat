-- Corregido a mano (ADR-019): el migrador crea el esquema antes, para su tabla de control
-- (migrationsSchema: analytics), así que aquí puede existir ya.
CREATE SCHEMA IF NOT EXISTS "analytics";
--> statement-breakpoint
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