import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { createPromotionsWorkflow, updatePromotionsWorkflow } from "@medusajs/medusa/core-flows"

import { taxExclusiveDiscount } from "../../modules/gst/context"

// The store's prices include GST, and so must a discount on its pieces (ADR 0117). The GST context
// refuses a line whose discount doesn't (piecePricePaise), and an automatic promotion reaches
// every cart it matches, so a promotion that would give one is refused where the operator saves
// it, in Admin, and not at every shopper's cart. These run after Medusa's own create and update
// steps and read the promotions as saved. Throwing fails the workflow, whose compensation deletes
// a new promotion or puts a changed one back.

async function refuseTaxExclusiveDiscounts(
  { promotions }: Readonly<{ promotions: readonly Readonly<{ id: string }>[] }>,
  { container }: Readonly<{ container: MedusaContainer }>
): Promise<void> {
  const { data: saved } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "promotion",
    fields: ["code", "is_tax_inclusive", "application_method.target_type"],
    filters: { id: promotions.map((promotion) => promotion.id) },
  })
  const problems = saved.flatMap((promotion) => taxExclusiveDiscount(promotion) ?? [])
  if (problems.length > 0) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `${problems.join("; ")}. The store's prices include GST, so a discount on its pieces must ` +
        `too: use Amount off products or Amount off order with "Does promotion include taxes?" ` +
        `switched on (Admin, Promotions)`
    )
  }
}

createPromotionsWorkflow.hooks.promotionsCreated(refuseTaxExclusiveDiscounts)
updatePromotionsWorkflow.hooks.promotionsUpdated(refuseTaxExclusiveDiscounts)
