import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261217224436 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "payment_attempt" drop constraint if exists "payment_attempt_refund_receipt_unique";`);
    this.addSql(`alter table if exists "payment_attempt" add column if not exists "last_reconciled_at" timestamptz null, add column if not exists "refund_receipt" text null, add column if not exists "refund_id" text null, add column if not exists "refund_status" text check ("refund_status" in ('pending', 'processed', 'failed')) null, add column if not exists "utr_or_arn" text null;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_payment_attempt_refund_receipt_unique" ON "payment_attempt" ("refund_receipt") WHERE deleted_at IS NULL;`);
    // A payment lesson 122 left waiting for its refund gets the one receipt its refund will carry.
    this.addSql(`update "payment_attempt" set "refund_receipt" = 'late_' || "id" where "status" in ('refund_pending', 'refund_failed') and "refund_receipt" is null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_payment_attempt_refund_receipt_unique";`);
    this.addSql(`alter table if exists "payment_attempt" drop column if exists "last_reconciled_at", drop column if exists "refund_receipt", drop column if exists "refund_id", drop column if exists "refund_status", drop column if exists "utr_or_arn";`);
  }

}
