import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261226062312 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "closed_account" drop constraint if exists "closed_account_customer_id_unique";`);
    this.addSql(`create table if not exists "closed_account" ("id" text not null, "customer_id" text not null, "mailbox_mark" text null, "closed_at" timestamptz not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "closed_account_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_closed_account_customer_id_unique" ON "closed_account" ("customer_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_closed_account_deleted_at" ON "closed_account" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_closed_account_mailbox_mark" ON "closed_account" ("mailbox_mark") WHERE mailbox_mark IS NOT NULL AND deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "closed_account" cascade;`);
  }

}
