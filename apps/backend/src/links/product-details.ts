import { defineLink } from "@medusajs/framework/utils"
import ProductModule from "@medusajs/medusa/product"

import CatalogModule from "../modules/catalog"

// A piece and its facts, one to one. Medusa keeps the pairs in a table of its own, and Query
// follows them: product_details.* on a product. Deleting a piece deletes its links, as Admin's
// delete does, and deleteCascade takes its facts with them.
export default defineLink(ProductModule.linkable.product, {
  linkable: CatalogModule.linkable.productDetails,
  deleteCascade: true,
})
