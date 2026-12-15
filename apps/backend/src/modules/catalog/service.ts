import { MedusaService } from "@medusajs/framework/utils"

import ListingValue from "./models/listing-value"
import ProductDetails from "./models/product-details"

// The catalog module's service: the reads and writes Medusa generates for product_details and
// listing_value, and nothing else. A save goes through a workflow (src/workflows/catalog), and a
// read that joins Medusa's products goes through Query.
export default class CatalogModuleService extends MedusaService({ ListingValue, ProductDetails }) {}
