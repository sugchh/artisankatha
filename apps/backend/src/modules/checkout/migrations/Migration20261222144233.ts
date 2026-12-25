import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261222144233 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "payment_attempt" add column if not exists "refund_taken_at" timestamptz null, add column if not exists "follow_up_failed_at" timestamptz null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "payment_attempt" drop column if exists "refund_taken_at", drop column if exists "follow_up_failed_at";`);
  }

}
