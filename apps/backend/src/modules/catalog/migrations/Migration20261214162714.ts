import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261214162714 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "product_details" add column if not exists "gst_rate_class" text check ("gst_rate_class" in ('flat_3', 'flat_5', 'apparel_threshold', 'flat_18')) null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "product_details" drop column if exists "gst_rate_class";`);
  }

}
