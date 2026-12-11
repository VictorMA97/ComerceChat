-- Corregido a mano (MIGRACION §3.4): el esquema "loyalty" no se crea aquí. Lo crea `pnpm db:migrate`
-- con el administrador (tools/db, roles.ts), con el rol del servicio como dueño; el rol no tiene
-- permiso para crear esquemas.
CREATE TABLE "loyalty"."coupon_issuances" (
	"id" uuid PRIMARY KEY NOT NULL,
	"merchant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"promotion_id" uuid,
	"reward_id" uuid,
	"code" text NOT NULL,
	"title" text NOT NULL,
	"discount_cents" bigint NOT NULL,
	"min_spend_cents" bigint DEFAULT 0 NOT NULL,
	"valid_from" timestamp with time zone NOT NULL,
	"valid_to" timestamp with time zone NOT NULL,
	"redeemed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "coupon_issuances_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "loyalty"."loyalty_accounts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"program_id" uuid NOT NULL,
	"balance_cached" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "loyalty"."loyalty_programs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"merchant_id" uuid NOT NULL,
	"type" text DEFAULT 'POINTS' NOT NULL,
	"earn_rule" jsonb NOT NULL,
	"hold_hours" integer DEFAULT 24 NOT NULL,
	"expiry_days" integer DEFAULT 365 NOT NULL,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "loyalty_programs_merchant_id_unique" UNIQUE("merchant_id")
);
--> statement-breakpoint
CREATE TABLE "loyalty"."loyalty_rewards" (
	"id" uuid PRIMARY KEY NOT NULL,
	"program_id" uuid NOT NULL,
	"name" text NOT NULL,
	"cost_points" integer NOT NULL,
	"discount_cents" bigint NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "loyalty"."points_ledger_entries" (
	"id" uuid PRIMARY KEY NOT NULL,
	"account_id" uuid NOT NULL,
	"type" text NOT NULL,
	"points" integer NOT NULL,
	"status" text NOT NULL,
	"payment_id" uuid,
	"coupon_id" uuid,
	"reason" text,
	"created_by" text,
	"available_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "loyalty"."promotions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"merchant_id" uuid NOT NULL,
	"template" text NOT NULL,
	"name" text NOT NULL,
	"rules" jsonb NOT NULL,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"starts_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ends_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "loyalty"."idempotency_keys" (
	"id" uuid PRIMARY KEY NOT NULL,
	"scope" text NOT NULL,
	"key" text NOT NULL,
	"request_hash" text NOT NULL,
	"status_code" bigint,
	"response" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "loyalty"."outbox_events" (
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
ALTER TABLE "loyalty"."coupon_issuances" ADD CONSTRAINT "coupon_issuances_promotion_id_promotions_id_fk" FOREIGN KEY ("promotion_id") REFERENCES "loyalty"."promotions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty"."coupon_issuances" ADD CONSTRAINT "coupon_issuances_reward_id_loyalty_rewards_id_fk" FOREIGN KEY ("reward_id") REFERENCES "loyalty"."loyalty_rewards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty"."loyalty_accounts" ADD CONSTRAINT "loyalty_accounts_program_id_loyalty_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "loyalty"."loyalty_programs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty"."loyalty_rewards" ADD CONSTRAINT "loyalty_rewards_program_id_loyalty_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "loyalty"."loyalty_programs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty"."points_ledger_entries" ADD CONSTRAINT "points_ledger_entries_account_id_loyalty_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "loyalty"."loyalty_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "coupon_issuances_promotion_idx" ON "loyalty"."coupon_issuances" USING btree ("promotion_id");--> statement-breakpoint
CREATE UNIQUE INDEX "coupon_issuances_promotion_user_uq" ON "loyalty"."coupon_issuances" USING btree ("promotion_id","user_id") WHERE "loyalty"."coupon_issuances"."promotion_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "loyalty_accounts_user_program_uq" ON "loyalty"."loyalty_accounts" USING btree ("user_id","program_id");--> statement-breakpoint
CREATE INDEX "points_ledger_account_idx" ON "loyalty"."points_ledger_entries" USING btree ("account_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "points_ledger_earn_payment_uq" ON "loyalty"."points_ledger_entries" USING btree ("payment_id") WHERE "loyalty"."points_ledger_entries"."type" = 'EARN';--> statement-breakpoint
CREATE UNIQUE INDEX "idempotency_keys_scope_key_uq" ON "loyalty"."idempotency_keys" USING btree ("scope","key");--> statement-breakpoint
CREATE INDEX "outbox_events_unpublished_idx" ON "loyalty"."outbox_events" USING btree ("created_at") WHERE "loyalty"."outbox_events"."published_at" is null;