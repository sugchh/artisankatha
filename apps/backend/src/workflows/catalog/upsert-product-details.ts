import type { ProductDetailsInput } from "@artisankatha/shared"
import { Modules } from "@medusajs/framework/utils"
import {
  WorkflowResponse,
  createWorkflow,
  transform,
  when,
} from "@medusajs/framework/workflows-sdk"
import {
  acquireLockStep,
  createRemoteLinkStep,
  releaseLockStep,
  useQueryGraphStep,
} from "@medusajs/medusa/core-flows"

import { CATALOG_MODULE } from "../../modules/catalog"
import { CATALOG_WRITE_LOCK } from "./lock"
import { refreshCatalogueStep } from "./steps/refresh-catalogue"
import { upsertProductDetailsStep } from "./steps/upsert-product-details"
import { validateProductDetailsStep } from "./steps/validate-product-details"
import { writeVariantSkusStep } from "./steps/write-variant-skus"

// The one way to save a piece's facts (ADR 0111). A save replaces the facts: a fact it leaves out
// goes back to its default, as in the old store, so the facts form sends every fact. One save runs
// at a time, in the whole store: a failed save's undo can't put back what it read before another
// save wrote, and no listing value that a save names is deleted while it runs (ADR 0122). The
// workflow refuses a product that doesn't exist, checks the facts with the shared schema, and writes
// the piece's one product_details row, with the row's link to the product when the row is new. Then
// it writes the SKUs the operator set on the piece's own variants, where Medusa's unique index
// refuses a SKU that another variant holds. A step that fails makes Medusa undo the steps that ran,
// so a refused SKU leaves the facts and the link as they were. The last step tells the storefront,
// so the piece's page shows the save at its next request.

export type UpsertProductDetailsWorkflowInput = {
  product_id: string
  details: ProductDetailsInput
  /** SKUs the operator set for the piece's own variants. */
  variants?: { id: string; sku: string }[]
}

export const upsertProductDetailsWorkflow = createWorkflow(
  "upsert-product-details",
  function (input: UpsertProductDetailsWorkflowInput) {
    acquireLockStep(CATALOG_WRITE_LOCK)
    useQueryGraphStep({
      entity: "product",
      fields: ["id"],
      filters: { id: input.product_id },
      options: { throwIfKeyNotFound: true },
    })
    const details = validateProductDetailsStep({ details: input.details })
    const upserted = upsertProductDetailsStep({ product_id: input.product_id, details })

    when("new-row", { upserted }, ({ upserted }) => upserted.created).then(() => {
      // The link's two sides in defineLink's order: the product, then its facts.
      const links = transform({ upserted }, ({ upserted }) => [
        {
          [Modules.PRODUCT]: { product_id: upserted.product_id },
          [CATALOG_MODULE]: { product_details_id: upserted.id },
        },
      ])
      createRemoteLinkStep(links)
    })

    writeVariantSkusStep({ product_id: input.product_id, variants: input.variants })
    releaseLockStep({ key: CATALOG_WRITE_LOCK.key })
    refreshCatalogueStep()
    return new WorkflowResponse(upserted)
  }
)
