import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261223205519 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "saved_version" ("id" text not null, "page" text not null, "content" jsonb not null, "saved_at" timestamptz not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "saved_version_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_saved_version_deleted_at" ON "saved_version" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_saved_version_page_saved_at" ON "saved_version" ("page", "saved_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "saved_version" cascade;`);
  }

}
