import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261215141158 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "listing_value" drop constraint if exists "listing_value_field_words_unique";`);
    this.addSql(`create table if not exists "listing_value" ("id" text not null, "field" text check ("field" in ('stock_nature', 'making_method', 'material', 'spec')) not null, "words" text not null, "behaves_as" text null, "claims" jsonb null, "unit" text null, "is_size" boolean null, "retired" boolean not null default false, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "listing_value_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_listing_value_deleted_at" ON "listing_value" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_listing_value_field_words_unique" ON "listing_value" ("field", "words") WHERE deleted_at IS NULL;`);

    this.addSql(`alter table if exists "product_details" drop constraint if exists "product_details_stock_nature_check";`);
    this.addSql(`alter table if exists "product_details" drop constraint if exists "product_details_making_method_check";`);

    this.addSql(`alter table if exists "product_details" alter column "stock_nature" type text using ("stock_nature"::text);`);
    this.addSql(`alter table if exists "product_details" alter column "making_method" type text using ("making_method"::text);`);
    this.addSql(`alter table if exists "product_details" add constraint product_details_stock_nature_check check(stock_nature IN ('one_of_a_kind', 'small_batch', 'made_to_order') OR starts_with(stock_nature, 'lval_'));`);
    this.addSql(`alter table if exists "product_details" add constraint product_details_making_method_check check(making_method IN ('hand_block_printed', 'handwoven', 'hand_embroidered', 'hand_painted', 'lost_wax_cast', 'hand_plaited', 'hand_carved', 'wheel_thrown', 'other') OR starts_with(making_method, 'lval_'));`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "listing_value" cascade;`);

    this.addSql(`alter table if exists "product_details" drop constraint if exists product_details_stock_nature_check;`);
    this.addSql(`alter table if exists "product_details" drop constraint if exists product_details_making_method_check;`);

    this.addSql(`alter table if exists "product_details" add constraint "product_details_stock_nature_check" check("stock_nature" in ('one_of_a_kind', 'small_batch', 'made_to_order'));`);
    this.addSql(`alter table if exists "product_details" add constraint "product_details_making_method_check" check("making_method" in ('hand_block_printed', 'handwoven', 'hand_embroidered', 'hand_painted', 'lost_wax_cast', 'hand_plaited', 'hand_carved', 'wheel_thrown', 'other'));`);
  }

}
