import { CREDIT_NOTE_REASONS, PAYMENT_PROVIDERS, SUPPLY_TYPES } from "@artisankatha/shared"
import { model } from "@medusajs/framework/utils"

import { TAX_DOCUMENT_KINDS, TAX_DOCUMENT_SERIES } from "../numbering"
import type { DocumentTotals, PartySnapshot, SellerSnapshot, TaxedLine } from "../snapshot"

/** A document's standing: a cancelled one keeps its number, and a skipped one is a floor row written after a restore. */
const TAX_DOCUMENT_STATUSES = ["issued", "cancelled", "skipped"] as const

// GST invoices and credit notes in one table (ADR 0140, ADR 0144). A credit note names the invoice
// it corrects, why, and the refund, return or cancelled order it answers, one note each, which the
// partial unique index on `refund_ref` holds. A `skipped` row carries a number and nothing else, so
// the snapshot's columns can be null; an issued invoice always has them. An order has one issued
// invoice at most, beside those that an edit before its parcel had replaced, which are cancelled
// (ADR 0192). Nothing deletes a tax document, and the numbering reads deleted rows too, so a number once used is never used again.
const TaxDocument = model
  .define(
    { name: "TaxDocument", tableName: "tax_document" },
    {
      id: model.id({ prefix: "tax" }).primaryKey(),
      kind: model.enum([...TAX_DOCUMENT_KINDS]),
      series: model.enum(Object.values(TAX_DOCUMENT_SERIES)),
      /** "26-27": 1 April to 31 March in IST. */
      financial_year: model.text(),
      seq: model.number(),
      /** "AK/26-27/000123": at most 16 characters (CGST Rules 46 and 53). */
      number: model.text(),
      order_id: model.text().nullable(),
      order_display_id: model.number().nullable(),
      payment_method: model.enum([...PAYMENT_PROVIDERS]).nullable(),
      /** A credit note's: the invoice it corrects. */
      invoice_id: model.text().nullable(),
      reason: model.enum([...CREDIT_NOTE_REASONS]).nullable(),
      /** A credit note's: the refund or the return it answers, or the order for a cancellation. */
      refund_ref: model.text().nullable(),
      seller: model.json<SellerSnapshot>().nullable(),
      buyer: model.json<PartySnapshot>().nullable(),
      delivery_address: model.json<PartySnapshot>().nullable(),
      /** The GST state code of the delivery state. */
      place_of_supply_code: model.text().nullable(),
      supply_type: model.enum([...SUPPLY_TYPES]).nullable(),
      /** Printed as "Reverse charge: No". */
      reverse_charge: model.boolean().default(false),
      /** An invoice's lines are its pieces' (InvoiceLine), a credit note's what it takes back. */
      lines: model.json<readonly TaxedLine[]>().nullable(),
      shipping: model.json<TaxedLine>().nullable(),
      totals: model.json<DocumentTotals>().nullable(),
      status: model.enum([...TAX_DOCUMENT_STATUSES]).default("issued"),
      issued_at: model.dateTime(),
    }
  )
  .indexes([
    { on: ["number"], unique: true },
    { on: ["series", "financial_year", "seq"], unique: true },
    { on: ["order_id"], unique: true, where: "kind = 'invoice' AND status = 'issued'" },
    { on: ["refund_ref"], unique: true, where: "refund_ref IS NOT NULL" },
  ])

export default TaxDocument
