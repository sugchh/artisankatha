import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261217185623 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "payment_attempt" drop constraint if exists "payment_attempt_razorpay_order_id_unique";`);
    this.addSql(`create table if not exists "payment_attempt" ("id" text not null, "cart_id" text not null, "provider" text check ("provider" in ('razorpay', 'cod')) not null, "status" text check ("status" in ('active', 'settling', 'converted', 'expired', 'refund_pending', 'refunded', 'refund_failed')) not null default 'active', "end_reason" text check ("end_reason" in ('superseded', 'lapsed', 'abandoned')) null, "content_hash" text not null, "amount_paise" integer not null, "currency" text not null default 'inr', "expires_at" timestamptz not null, "hold_lines" jsonb not null, "razorpay_order_id" text null, "razorpay_payment_id" text null, "payment_session_id" text null, "order_id" text null, "late" boolean not null default false, "last_error" text null, "settled_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "payment_attempt_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_payment_attempt_deleted_at" ON "payment_attempt" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_payment_attempt_status_expires_at" ON "payment_attempt" ("status", "expires_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_payment_attempt_cart_id" ON "payment_attempt" ("cart_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_payment_attempt_razorpay_order_id_unique" ON "payment_attempt" ("razorpay_order_id") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "payment_attempt" cascade;`);
  }

}
