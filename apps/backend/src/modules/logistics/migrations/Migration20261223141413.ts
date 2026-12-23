import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261223141413 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "shipment" add column if not exists "address_key" text null, add column if not exists "scans_waiting" jsonb null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "shipment" drop column if exists "address_key", drop column if exists "scans_waiting";`);
  }

}
