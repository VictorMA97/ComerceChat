-- Añadido a mano (ADR-019): PostGIS, para venues.merchant_locations.geo. Ya existe si la API migró
-- antes (su línea base la crea); aquí, para que el servicio no dependa de ello.
CREATE EXTENSION IF NOT EXISTS postgis;--> statement-breakpoint
-- Corregido a mano (ADR-019): el migrador crea el esquema antes, para su tabla de control
-- (migrationsSchema: venues), así que aquí puede existir ya.
CREATE SCHEMA IF NOT EXISTS "venues";
--> statement-breakpoint
CREATE TYPE "venues"."merchant_status" AS ENUM('ONBOARDING', 'ACTIVE', 'SUSPENDED', 'REJECTED');--> statement-breakpoint
CREATE TYPE "venues"."qr_code_status" AS ENUM('ACTIVE', 'REVOKED', 'CONSUMED', 'EXPIRED');--> statement-breakpoint
CREATE TYPE "venues"."qr_code_type" AS ENUM('STATIC_TABLE', 'STATIC_COUNTER', 'DYNAMIC_AMOUNT');--> statement-breakpoint
CREATE TABLE "venues"."merchant_locations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"merchant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"address" text NOT NULL,
	"geo" geography(Point, 4326) NOT NULL, -- Corregido a mano (ADR-019): sin comillas.
	"timezone" text DEFAULT 'Europe/Madrid' NOT NULL,
	"opening_hours" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"category" text NOT NULL,
	"pos_integration_id" uuid,
	"tip_config" jsonb DEFAULT '{"enabled":true,"percentages":[0,5,10]}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "venues"."merchants" (
	"id" uuid PRIMARY KEY NOT NULL,
	"legal_name" text NOT NULL,
	"tax_id" text NOT NULL,
	"brand_name" text NOT NULL,
	"logo_url" text,
	"status" "venues"."merchant_status" DEFAULT 'ONBOARDING' NOT NULL,
	"psp" text,
	"psp_account_id" text,
	"psp_kyb_status" text,
	"plan_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "merchants_psp_account_id_unique" UNIQUE("psp_account_id")
);
--> statement-breakpoint
CREATE TABLE "venues"."tables" (
	"id" uuid PRIMARY KEY NOT NULL,
	"location_id" uuid NOT NULL,
	"label" text NOT NULL,
	"capacity" integer DEFAULT 4 NOT NULL,
	"external_table_id" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "venues"."qr_codes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"type" "venues"."qr_code_type" NOT NULL,
	"location_id" uuid NOT NULL,
	"table_id" uuid,
	"short_code" text NOT NULL,
	"signature" text NOT NULL,
	"currency" char(3) DEFAULT 'EUR' NOT NULL,
	"expires_at" timestamp with time zone,
	"status" "venues"."qr_code_status" DEFAULT 'ACTIVE' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "qr_codes_short_code_unique" UNIQUE("short_code")
);
--> statement-breakpoint
CREATE TABLE "venues"."outbox_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"aggregate" text NOT NULL,
	"aggregate_id" text NOT NULL,
	"type" text NOT NULL,
	"payload" jsonb NOT NULL,
	"trace_context" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "venues"."merchant_locations" ADD CONSTRAINT "merchant_locations_merchant_id_merchants_id_fk" FOREIGN KEY ("merchant_id") REFERENCES "venues"."merchants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "venues"."tables" ADD CONSTRAINT "tables_location_id_merchant_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "venues"."merchant_locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "venues"."qr_codes" ADD CONSTRAINT "qr_codes_location_id_merchant_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "venues"."merchant_locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "venues"."qr_codes" ADD CONSTRAINT "qr_codes_table_id_tables_id_fk" FOREIGN KEY ("table_id") REFERENCES "venues"."tables"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "merchant_locations_merchant_idx" ON "venues"."merchant_locations" USING btree ("merchant_id");--> statement-breakpoint
CREATE INDEX "merchant_locations_geo_idx" ON "venues"."merchant_locations" USING gist ("geo");--> statement-breakpoint
CREATE UNIQUE INDEX "tables_location_label_uq" ON "venues"."tables" USING btree ("location_id","label");--> statement-breakpoint
CREATE INDEX "qr_codes_table_idx" ON "venues"."qr_codes" USING btree ("table_id");--> statement-breakpoint
CREATE INDEX "qr_codes_location_idx" ON "venues"."qr_codes" USING btree ("location_id");--> statement-breakpoint
CREATE UNIQUE INDEX "qr_codes_one_active_per_table_uq" ON "venues"."qr_codes" USING btree ("table_id") WHERE "venues"."qr_codes"."status" = 'ACTIVE' and "venues"."qr_codes"."type" = 'STATIC_TABLE';--> statement-breakpoint
CREATE INDEX "outbox_events_unpublished_idx" ON "venues"."outbox_events" USING btree ("created_at") WHERE "venues"."outbox_events"."published_at" is null;