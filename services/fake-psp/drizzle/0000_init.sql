-- Corregido a mano (MIGRACION §3.4): el esquema "fake_psp" no se crea aquí. Lo crea `pnpm db:migrate`
-- con el administrador (tools/db, roles.ts), con el rol del servicio como dueño; el rol no tiene
-- permiso para crear esquemas.
CREATE TABLE "fake_psp"."fake_psp_sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"payment_id" uuid NOT NULL,
	"merchant_name" text NOT NULL,
	"statement_descriptor" text NOT NULL,
	"amount_cents" bigint NOT NULL,
	"platform_fee_cents" bigint NOT NULL,
	"status" text DEFAULT 'OPEN' NOT NULL,
	"return_url" text NOT NULL,
	"notify_url" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
