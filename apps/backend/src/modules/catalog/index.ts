import { Module } from "@medusajs/framework/utils"

import CatalogModuleService from "./service"

// The store's own catalog module: a piece's facts, in a table of its own. Its name is the key
// that container.resolve takes and the key of a link's side, so it holds no dash: letters,
// digits and underscores only.
export const CATALOG_MODULE = "catalog"

export default Module(CATALOG_MODULE, { service: CatalogModuleService })
