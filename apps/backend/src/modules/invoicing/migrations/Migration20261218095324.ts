import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261218095324 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "tax_document" drop constraint if exists "tax_document_refund_ref_unique";`);
    this.addSql(`alter table if exists "tax_document" drop constraint if exists "tax_document_order_id_unique";`);
    this.addSql(`alter table if exists "tax_document" drop constraint if exists "tax_document_series_financial_year_seq_unique";`);
    this.addSql(`alter table if exists "tax_document" drop constraint if exists "tax_document_number_unique";`);
    this.addSql(`create table if not exists "tax_document" ("id" text not null, "kind" text check ("kind" in ('invoice', 'credit_note')) not null, "series" text check ("series" in ('AK', 'AKCN')) not null, "financial_year" text not null, "seq" integer not null, "number" text not null, "order_id" text null, "order_display_id" integer null, "payment_method" text check ("payment_method" in ('razorpay', 'cod')) null, "invoice_id" text null, "reason" text check ("reason" in ('refund', 'return', 'rto', 'cancellation')) null, "refund_ref" text null, "seller" jsonb null, "buyer" jsonb null, "delivery_address" jsonb null, "place_of_supply_code" text null, "supply_type" text check ("supply_type" in ('intra_state', 'inter_state')) null, "reverse_charge" boolean not null default false, "lines" jsonb null, "shipping" jsonb null, "totals" jsonb null, "status" text check ("status" in ('issued', 'cancelled', 'skipped')) not null default 'issued', "issued_at" timestamptz not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "tax_document_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_tax_document_deleted_at" ON "tax_document" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_tax_document_number_unique" ON "tax_document" ("number") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_tax_document_series_financial_year_seq_unique" ON "tax_document" ("series", "financial_year", "seq") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_tax_document_order_id_unique" ON "tax_document" ("order_id") WHERE kind = 'invoice' AND deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_tax_document_refund_ref_unique" ON "tax_document" ("refund_ref") WHERE refund_ref IS NOT NULL AND deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "tax_document" cascade;`);
  }

}
