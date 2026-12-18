import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261218155625 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "shipment" drop constraint if exists "shipment_awb_unique";`);
    this.addSql(`alter table if exists "shipment" drop constraint if exists "shipment_sr_order_ref_unique";`);
    this.addSql(`create table if not exists "shipment" ("id" text not null, "order_id" text not null, "fulfillment_id" text null, "sr_order_ref" text not null, "sr_order_id" text null, "sr_shipment_id" text null, "awb" text null, "label_url" text null, "tracking_url" text null, "ewaybill_no" text null, "stage" text check ("stage" in ('draft', 'order_created', 'awb_assigned', 'pickup_requested', 'label_ready', 'rto', 'cancelled')) not null default 'draft', "last_status_label" text null, "last_status_at" timestamptz null, "last_error" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "shipment_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_shipment_deleted_at" ON "shipment" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_shipment_order_id" ON "shipment" ("order_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_shipment_sr_order_ref_unique" ON "shipment" ("sr_order_ref") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_shipment_awb_unique" ON "shipment" ("awb") WHERE awb IS NOT NULL AND deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "shipment" cascade;`);
  }

}
