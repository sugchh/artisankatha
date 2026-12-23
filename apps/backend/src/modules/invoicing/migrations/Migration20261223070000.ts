import { Migration } from "@medusajs/framework/mikro-orm/migrations";

// An order has one issued invoice, beside those that an edit before its parcel had replaced (ADR 0171).
// Written by hand: medusa db:generate sees no change in an index whose name stays.
export class Migration20261223070000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`drop index if exists "IDX_tax_document_order_id_unique";`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_tax_document_order_id_unique" ON "tax_document" ("order_id") WHERE kind = 'invoice' AND status = 'issued' AND deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_tax_document_order_id_unique";`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_tax_document_order_id_unique" ON "tax_document" ("order_id") WHERE kind = 'invoice' AND deleted_at IS NULL;`);
  }

}
