-- Línea base de table-payments como servicio (MS F6, MIGRACION §3.4): sustituye a las 0000–0008 de
-- apps/api. Su outbox y sus Idempotency-Key pasan de `platform` (que desaparece) a su esquema.
-- Corregido a mano (MIGRACION §3.4): el esquema "payments" no se crea aquí. Lo crea `pnpm db:migrate`
-- con el administrador (tools/db, roles.ts), con el rol del servicio como dueño; el rol no tiene
-- permiso para crear esquemas.
CREATE TYPE "payments"."allocation_status" AS ENUM('RESERVED', 'PAID', 'RELEASED');--> statement-breakpoint
CREATE TYPE "payments"."order_source" AS ENUM('QR', 'POS', 'COUNTER');--> statement-breakpoint
CREATE TYPE "payments"."order_status" AS ENUM('OPEN', 'SENT', 'IN_PREPARATION', 'SERVED', 'PAID', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "payments"."payment_method" AS ENUM('CARD', 'APPLE_PAY', 'GOOGLE_PAY', 'BIZUM', 'ALIPAY_PLUS', 'WECHAT_PAY');--> statement-breakpoint
CREATE TYPE "payments"."payment_qr_status" AS ENUM('ACTIVE', 'REVOKED', 'CONSUMED', 'EXPIRED');--> statement-breakpoint
CREATE TYPE "payments"."payment_status" AS ENUM('CREATED', 'AUTHORIZED', 'CAPTURED', 'FAILED', 'PARTIALLY_REFUNDED', 'REFUNDED', 'DISPUTED', 'CHARGED_BACK');--> statement-breakpoint
CREATE TYPE "payments"."transaction_type" AS ENUM('CHARGE', 'REFUND', 'CHARGEBACK', 'CHARGEBACK_REVERSAL', 'PAYOUT', 'FEE');--> statement-breakpoint
CREATE TABLE "payments"."order_items" (
	"id" uuid PRIMARY KEY NOT NULL,
	"order_id" uuid NOT NULL,
	"product_id" uuid,
	"pos_line_id" text,
	"name_snapshot" text NOT NULL,
	"qty" integer NOT NULL,
	"unit_price_cents" bigint NOT NULL,
	"modifiers" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payments"."orders" (
	"id" uuid PRIMARY KEY NOT NULL,
	"location_id" uuid NOT NULL,
	"table_id" uuid,
	"user_id" uuid,
	"source" "payments"."order_source" NOT NULL,
	"status" "payments"."order_status" DEFAULT 'OPEN' NOT NULL,
	"subtotal_cents" bigint DEFAULT 0 NOT NULL,
	"discount_cents" bigint DEFAULT 0 NOT NULL,
	"total_cents" bigint DEFAULT 0 NOT NULL,
	"pos_external_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payments"."payment_qr_codes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"location_id" uuid NOT NULL,
	"table_id" uuid NOT NULL,
	"amount_cents" bigint NOT NULL,
	"currency" char(3) DEFAULT 'EUR' NOT NULL,
	"nonce" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"status" "payments"."payment_qr_status" DEFAULT 'ACTIVE' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payments"."order_allocations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"order_id" uuid NOT NULL,
	"payment_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"pos_line_id" text,
	"units" bigint,
	"amount_cents" bigint NOT NULL,
	"status" "payments"."allocation_status" DEFAULT 'RESERVED' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payments"."payments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"order_id" uuid,
	"location_id" uuid NOT NULL,
	"merchant_id" uuid NOT NULL,
	"table_id" uuid,
	"qr_code_id" uuid,
	"user_id" uuid,
	"psp" text NOT NULL,
	"psp_payment_id" text,
	"method" "payments"."payment_method",
	"card_last4" text,
	"amount_cents" bigint NOT NULL,
	"tip_cents" bigint DEFAULT 0 NOT NULL,
	"discount_cents" bigint DEFAULT 0 NOT NULL,
	"platform_fee_cents" bigint NOT NULL,
	"psp_fee_cents" bigint,
	"currency" char(3) DEFAULT 'EUR' NOT NULL,
	"status" "payments"."payment_status" DEFAULT 'CREATED' NOT NULL,
	"failure_reason" text,
	"statement_descriptor" text NOT NULL,
	"split_mode" text DEFAULT 'FULL' NOT NULL,
	"guest_session_id" text,
	"expires_at" timestamp with time zone NOT NULL,
	"captured_at" timestamp with time zone,
	"pos_registered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payments_psp_payment_id_unique" UNIQUE("psp_payment_id")
);
--> statement-breakpoint
CREATE TABLE "payments"."psp_webhook_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"psp" text NOT NULL,
	"psp_event_id" text NOT NULL,
	"type" text NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	"error" text
);
--> statement-breakpoint
CREATE TABLE "payments"."transactions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"payment_id" uuid NOT NULL,
	"type" "payments"."transaction_type" NOT NULL,
	"amount_cents" bigint NOT NULL,
	"psp_reference" text NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "transactions_psp_reference_unique" UNIQUE("psp_reference")
);
--> statement-breakpoint
CREATE TABLE "payments"."coupon_redemptions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"coupon_id" uuid NOT NULL,
	"payment_id" uuid NOT NULL,
	"discount_cents" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "coupon_redemptions_coupon_id_unique" UNIQUE("coupon_id")
);
--> statement-breakpoint
CREATE TABLE "payments"."coupons" (
	"id" uuid PRIMARY KEY NOT NULL,
	"merchant_id" uuid NOT NULL,
	"user_id" uuid,
	"code" text NOT NULL,
	"title" text NOT NULL,
	"discount_cents" bigint NOT NULL,
	"min_spend_cents" bigint DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"reserved_payment_id" uuid,
	"reserved_until" timestamp with time zone,
	"valid_from" timestamp with time zone DEFAULT now() NOT NULL,
	"valid_to" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "coupons_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "payments"."idempotency_keys" (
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
CREATE TABLE "payments"."outbox_events" (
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
ALTER TABLE "payments"."order_items" ADD CONSTRAINT "order_items_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "payments"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments"."order_allocations" ADD CONSTRAINT "order_allocations_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "payments"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments"."order_allocations" ADD CONSTRAINT "order_allocations_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "payments"."payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments"."payments" ADD CONSTRAINT "payments_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "payments"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments"."payments" ADD CONSTRAINT "payments_qr_code_id_payment_qr_codes_id_fk" FOREIGN KEY ("qr_code_id") REFERENCES "payments"."payment_qr_codes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments"."transactions" ADD CONSTRAINT "transactions_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "payments"."payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments"."coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_coupon_id_coupons_id_fk" FOREIGN KEY ("coupon_id") REFERENCES "payments"."coupons"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments"."coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "payments"."payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments"."coupons" ADD CONSTRAINT "coupons_reserved_payment_id_payments_id_fk" FOREIGN KEY ("reserved_payment_id") REFERENCES "payments"."payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "orders_location_pos_external_uq" ON "payments"."orders" USING btree ("location_id","pos_external_id") WHERE "payments"."orders"."pos_external_id" is not null;--> statement-breakpoint
CREATE INDEX "orders_table_idx" ON "payments"."orders" USING btree ("table_id");--> statement-breakpoint
CREATE INDEX "payment_qr_codes_table_idx" ON "payments"."payment_qr_codes" USING btree ("table_id","created_at");--> statement-breakpoint
CREATE INDEX "order_allocations_order_status_idx" ON "payments"."order_allocations" USING btree ("order_id","status");--> statement-breakpoint
CREATE INDEX "order_allocations_payment_idx" ON "payments"."order_allocations" USING btree ("payment_id");--> statement-breakpoint
CREATE INDEX "payments_order_idx" ON "payments"."payments" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "payments_qr_code_idx" ON "payments"."payments" USING btree ("qr_code_id");--> statement-breakpoint
CREATE INDEX "payments_status_expires_idx" ON "payments"."payments" USING btree ("status","expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "psp_webhook_events_psp_event_uq" ON "payments"."psp_webhook_events" USING btree ("psp","psp_event_id");--> statement-breakpoint
CREATE INDEX "coupons_user_merchant_idx" ON "payments"."coupons" USING btree ("user_id","merchant_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "idempotency_keys_scope_key_uq" ON "payments"."idempotency_keys" USING btree ("scope","key");--> statement-breakpoint
CREATE INDEX "outbox_events_unpublished_idx" ON "payments"."outbox_events" USING btree ("created_at") WHERE "payments"."outbox_events"."published_at" is null;