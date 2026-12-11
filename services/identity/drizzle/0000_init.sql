-- Corregido a mano (MIGRACION §3.4): el esquema "identity" no se crea aquí. Lo crea `pnpm db:migrate`
-- con el administrador (tools/db, roles.ts), con el rol del servicio como dueño; el rol no tiene
-- permiso para crear esquemas.
CREATE TYPE "identity"."consent_type" AS ENUM('TERMS', 'MKT_PLATFORM', 'SHARE_WITH_MERCHANT');--> statement-breakpoint
CREATE TYPE "identity"."merchant_user_role" AS ENUM('OWNER', 'MANAGER', 'STAFF');--> statement-breakpoint
CREATE TYPE "identity"."user_status" AS ENUM('ACTIVE', 'BLOCKED', 'DELETED');--> statement-breakpoint
CREATE TABLE "identity"."merchant_user_recovery_codes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"merchant_user_id" uuid NOT NULL,
	"code_hash" text NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "identity"."merchant_users" (
	"id" uuid PRIMARY KEY NOT NULL,
	"merchant_id" uuid NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"role" "identity"."merchant_user_role" NOT NULL,
	"mfa_enabled" boolean DEFAULT false NOT NULL,
	"mfa_secret_enc" text,
	"mfa_enabled_at" timestamp with time zone,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "merchant_users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "identity"."user_consents" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"type" "identity"."consent_type" NOT NULL,
	"merchant_id" uuid,
	"granted" boolean NOT NULL,
	"version" text NOT NULL,
	"source" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "identity"."users" (
	"id" uuid PRIMARY KEY NOT NULL,
	"phone_e164_enc" text NOT NULL,
	"phone_hash" text NOT NULL,
	"email_enc" text,
	"name" text,
	"birthdate" date,
	"locale" text DEFAULT 'es' NOT NULL,
	"status" "identity"."user_status" DEFAULT 'ACTIVE' NOT NULL,
	"risk_score" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_phone_hash_unique" UNIQUE("phone_hash")
);
--> statement-breakpoint
CREATE TABLE "identity"."outbox_events" (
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
ALTER TABLE "identity"."merchant_user_recovery_codes" ADD CONSTRAINT "merchant_user_recovery_codes_merchant_user_id_merchant_users_id_fk" FOREIGN KEY ("merchant_user_id") REFERENCES "identity"."merchant_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."user_consents" ADD CONSTRAINT "user_consents_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "merchant_user_recovery_codes_uq" ON "identity"."merchant_user_recovery_codes" USING btree ("merchant_user_id","code_hash");--> statement-breakpoint
CREATE INDEX "user_consents_lookup_idx" ON "identity"."user_consents" USING btree ("user_id","type","merchant_id","created_at");--> statement-breakpoint
CREATE INDEX "outbox_events_unpublished_idx" ON "identity"."outbox_events" USING btree ("created_at") WHERE "identity"."outbox_events"."published_at" is null;--> statement-breakpoint
-- Añadido a mano (ADR-016, ADR-028): los consentimientos son de solo inserción también en la base de
-- datos. TRUNCATE (el seed local) no dispara triggers de fila; en producción el rol del servicio no
-- tiene ese permiso. La función es del esquema identity: cada servicio tiene la suya.
CREATE FUNCTION "identity"."forbid_append_only_mutation"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'La tabla %.% es de solo inserción (%)', TG_TABLE_SCHEMA, TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$;--> statement-breakpoint
CREATE TRIGGER "user_consents_append_only" BEFORE UPDATE OR DELETE ON "identity"."user_consents"
  FOR EACH ROW EXECUTE FUNCTION "identity"."forbid_append_only_mutation"();
