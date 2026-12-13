import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261212191253 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "product_details" drop constraint if exists "product_details_product_id_unique";`);
    this.addSql(`create table if not exists "product_details" ("id" text not null, "product_id" text not null, "stock_nature" text check ("stock_nature" in ('one_of_a_kind', 'small_batch', 'made_to_order')) null, "dispatch_days_min" integer null, "dispatch_days_max" integer null, "cod_eligible" boolean not null default true, "returnable" boolean not null default true, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "product_details_pkey" primary key ("id"), constraint product_details_made_to_order_check check (NOT (stock_nature = 'made_to_order' AND (cod_eligible OR returnable))));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_product_details_deleted_at" ON "product_details" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_product_details_product_id_unique" ON "product_details" ("product_id") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "product_details" cascade;`);
  }

}
