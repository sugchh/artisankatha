import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261225211049 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "shipment" add column if not exists "earlier_awbs" text[] null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "shipment" drop column if exists "earlier_awbs";`);
  }

}
