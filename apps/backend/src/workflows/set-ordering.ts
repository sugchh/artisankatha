import type { OrderingBodyOutput } from "@artisankatha/shared"
import { MedusaError } from "@medusajs/framework/utils"
import { WorkflowResponse, createWorkflow, transform } from "@medusajs/framework/workflows-sdk"
import { updateStoresWorkflow, useQueryGraphStep } from "@medusajs/medusa/core-flows"

import { withOrdering } from "../lib/ordering"

/**
 * Pauses ordering, or opens it again, in the store's metadata, and answers that metadata (ADR
 * 0126). The store module's own event then tells the storefront, as after any edit of the store in
 * Admin (ADR 0051), so every page says so at its next request.
 */
export const setOrderingWorkflow = createWorkflow(
  "set-ordering",
  function (change: OrderingBodyOutput) {
    const { data: stores } = useQueryGraphStep({ entity: "store", fields: ["id", "metadata"] })
    const store = transform({ stores }, ({ stores: [store] }) => {
      if (!store) throw new MedusaError(MedusaError.Types.NOT_FOUND, "The store has no record yet")
      return store
    })
    const metadata = transform({ store, change }, ({ store, change }) =>
      withOrdering(store.metadata ?? null, change)
    )
    updateStoresWorkflow.runAsStep({
      input: { selector: { id: store.id }, update: { metadata } },
    })
    return new WorkflowResponse(metadata)
  }
)
