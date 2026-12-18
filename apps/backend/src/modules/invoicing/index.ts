import { Module } from "@medusajs/framework/utils"

import InvoicingModuleService from "./service"

// The invoicing module (ADR 0140): GST invoices, and credit notes from slice 67, in one
// `tax_document` table, their numbering for each series and financial year, the snapshot each
// renders from, and the PDF rendered on each request. Its workflows live under
// src/workflows/invoicing.
export const INVOICING_MODULE = "invoicing"

export default Module(INVOICING_MODULE, { service: InvoicingModuleService })
