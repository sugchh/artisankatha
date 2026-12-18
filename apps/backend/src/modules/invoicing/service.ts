import { MedusaService } from "@medusajs/framework/utils"

import TaxDocument from "./models/tax-document"

// The generated reads and writes of `tax_document`, and nothing else (ADR 0140). The numbering,
// the snapshot and the PDF sit beside it as functions, and every write goes through the workflows
// under src/workflows/invoicing.
export default class InvoicingModuleService extends MedusaService({ TaxDocument }) {}
