import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261213182016 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "product_details" add column if not exists "craft_key" text null, add column if not exists "whats_included" jsonb not null default '{"items":[],"excludes":[]}', add column if not exists "is_assorted" boolean not null default false, add column if not exists "assorted_note" text null, add column if not exists "making_method" text check ("making_method" in ('hand_block_printed', 'handwoven', 'hand_embroidered', 'hand_painted', 'lost_wax_cast', 'hand_plaited', 'hand_carved', 'wheel_thrown', 'other')) null, add column if not exists "loom_type" text check ("loom_type" in ('pit', 'frame', 'jacquard_handloom', 'unknown')) null, add column if not exists "materials" jsonb not null default '[]', add column if not exists "specs" jsonb not null default '[]', add column if not exists "care_text" text null, add column if not exists "image_notes" jsonb not null default '[]';`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "product_details" drop column if exists "craft_key", drop column if exists "whats_included", drop column if exists "is_assorted", drop column if exists "assorted_note", drop column if exists "making_method", drop column if exists "loom_type", drop column if exists "materials", drop column if exists "specs", drop column if exists "care_text", drop column if exists "image_notes";`);
  }

}
