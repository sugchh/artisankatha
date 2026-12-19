import { writeFile } from "node:fs/promises"
import path from "node:path"

import type { ExecArgs, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { scriptArguments } from "../config/env"
import { now } from "../lib/clock"
import { INVOICING_MODULE } from "../modules/invoicing"
import type { TaxDocumentRow } from "../modules/invoicing/document"
import {
  registerCsv,
  registerOptions,
  registerRows,
  type RegisterOptions,
} from "../modules/invoicing/register"
import type InvoicingModuleService from "../modules/invoicing/service"

// The monthly GST register the operator sends the CA (ADR 0144): every line of every invoice and
// credit note issued in the period, cancelled ones and skipped numbers included, as one CSV file
// (modules/invoicing/register.ts). The period is IST dates, both days included, and defaults to
// the previous month in IST; the file defaults to one named after the period. Git ignores only
// files named gst-register-*.csv, so a name given with --out keeps that shape. The file is the
// operator's alone to read (mode 0600). It reads the tax documents and writes nothing to the store.
// Run it from apps/backend:
//
//   npx medusa exec ./src/scripts/gst-register.ts -- --from 2026-11-01 --to 2026-11-30 --out gst-register-2026-11.csv

export default async function gstRegister({ container, args }: ExecArgs): Promise<void> {
  const options = registerOptions([...args, ...scriptArguments(process.argv)], now())
  const { documents, rows, out } = await runGstRegister(container, options)
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const count = (match: (document: TaxDocumentRow) => boolean) => documents.filter(match).length
  logger.info(
    `gst-register ${options.from} to ${options.to}: ${count((document) => document.kind === "invoice")} invoices and ${count((document) => document.kind === "credit_note")} credit notes, of which ${count((document) => document.status === "cancelled")} cancelled and ${count((document) => document.status === "skipped")} skipped, in ${rows.length} rows, written to ${out}`
  )
  for (const document of documents) {
    if (document.status === "skipped") logger.info(`gst-register: skipped ${document.number}`)
  }
}

/** Writes the register of the period to its file: the documents in number order, and the rows written. */
export async function runGstRegister(container: MedusaContainer, options: RegisterOptions) {
  const invoicing = container.resolve<InvoicingModuleService>(INVOICING_MODULE)
  const documents = await invoicing.listTaxDocuments(
    { issued_at: { $gte: options.start, $lt: options.end } },
    { order: { series: "ASC", financial_year: "ASC", seq: "ASC" } }
  )
  // The invoice a credit note corrects may be of an earlier period.
  const corrected = [
    ...new Set(documents.flatMap((document) => (document.invoice_id ? [document.invoice_id] : []))),
  ]
  const invoices = corrected.length === 0 ? [] : await invoicing.listTaxDocuments({ id: corrected })
  const rows = registerRows(
    documents,
    new Map(invoices.map((invoice) => [invoice.id, invoice.number]))
  )
  const out = path.resolve(options.out)
  await writeFile(out, registerCsv(rows), { mode: 0o600 })
  return { documents, rows, out }
}
