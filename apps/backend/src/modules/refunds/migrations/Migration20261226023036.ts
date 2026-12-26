import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261226023036 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "waiting_refund" ("id" text not null, "order_id" text not null, "payment_id" text not null, "refund_id" text not null, "receipt" text not null, "failed_id" text null, "amount_paise" integer not null, "asked_at" timestamptz not null, "told_at" timestamptz null, "dismissed_at" timestamptz null, "dismissed_by" text null, "ended_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "waiting_refund_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_waiting_refund_deleted_at" ON "waiting_refund" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_waiting_refund_order_id" ON "waiting_refund" ("order_id") WHERE ended_at IS NULL AND deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "waiting_refund" cascade;`);
  }

}
