import { MedusaService } from "@medusajs/framework/utils"

import ProductDetails from "./models/product-details"

// The catalog module's service: the reads and writes Medusa generates for product_details, and
// nothing else. A save goes through a workflow (slice 30), and a read that joins Medusa's
// products goes through Query.
export default class CatalogModuleService extends MedusaService({ ProductDetails }) {}
