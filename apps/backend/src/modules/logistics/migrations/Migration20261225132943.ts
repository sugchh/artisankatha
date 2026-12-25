import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261225132943 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "shipment" add column if not exists "returning_at" timestamptz null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "shipment" drop column if exists "returning_at";`);
  }

}
