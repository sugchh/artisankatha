import { Module } from "@medusajs/framework/utils"

import InvoicingModuleService from "./service"

// The invoicing module (ADR 0140, ADR 0144): GST invoices and their credit notes in one
// `tax_document` table, their numbering for each series and financial year, the snapshot each
// renders from, the rule for an order's corrections, the GST register's rows, and the PDF rendered
// on each request. Its workflows live under src/workflows/invoicing.
export const INVOICING_MODULE = "invoicing"

export default Module(INVOICING_MODULE, { service: InvoicingModuleService })
