import type { ProductDetails } from "@artisankatha/shared"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { CATALOG_MODULE } from "../../../modules/catalog"
import type CatalogModuleService from "../../../modules/catalog/service"

type UpsertInput = { product_id: string; details: ProductDetails }
type Upserted = { id: string; product_id: string; created: boolean }

type DetailsRow = Awaited<ReturnType<CatalogModuleService["listProductDetails"]>>[number]
type Undo = { created_id: string } | { previous: DetailsRow }

/** The row without its timestamps, so the facts it held go back as they were. */
function previousColumns(row: DetailsRow) {
  const { created_at, updated_at, deleted_at, ...columns } = row
  return columns
}

// One row for each piece: the row there is gets the new facts, or a new row is made. The step's
// undo puts the previous facts back, or deletes the new row.
export const upsertProductDetailsStep = createStep(
  "upsert-product-details",
  async ({ product_id, details }: UpsertInput, { container }) => {
    const catalog = container.resolve<CatalogModuleService>(CATALOG_MODULE)
    const [existing] = await catalog.listProductDetails({ product_id }, { take: 1 })
    if (existing) {
      await catalog.updateProductDetails({ ...details, id: existing.id })
      return new StepResponse<Upserted, Undo>(
        { id: existing.id, product_id, created: false },
        { previous: existing }
      )
    }
    const created = await catalog.createProductDetails({ ...details, product_id })
    return new StepResponse<Upserted, Undo>(
      { id: created.id, product_id, created: true },
      { created_id: created.id }
    )
  },
  async (undo, { container }) => {
    if (!undo) return
    const catalog = container.resolve<CatalogModuleService>(CATALOG_MODULE)
    if ("created_id" in undo) {
      await catalog.deleteProductDetails(undo.created_id)
      return
    }
    await catalog.updateProductDetails(previousColumns(undo.previous))
  }
)
