import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261215112903 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "product_details" add column if not exists "state_code" text null, add column if not exists "district" text null, add column if not exists "cluster" text null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "product_details" drop column if exists "state_code", drop column if exists "district", drop column if exists "cluster";`);
  }

}
