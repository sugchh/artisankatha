import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { createPromotionsWorkflow, updatePromotionsWorkflow } from "@medusajs/medusa/core-flows"

import { fixedDeliveryDiscount, taxExclusiveDiscount } from "../../modules/gst/context"

// The store's prices include GST, and so must a discount on its pieces (ADR 0117). The GST context
// refuses a line whose discount doesn't (piecePricePaise), and an automatic promotion reaches
// every cart it matches, so a promotion that would give one is refused where the operator saves
// it, in Admin, and not at every shopper's cart. These run after Medusa's own create and update
// steps and read the promotions as saved. A fixed amount off the delivery is refused there too, since
// Medusa takes it off before GST, and so more than it says (ADR 0173). Throwing fails the workflow,
// whose compensation deletes a new promotion or puts a changed one back.

async function refuseUncountableDiscounts(
  { promotions }: Readonly<{ promotions: readonly Readonly<{ id: string }>[] }>,
  { container }: Readonly<{ container: MedusaContainer }>
): Promise<void> {
  const { data: saved } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "promotion",
    fields: [
      "code",
      "is_tax_inclusive",
      "application_method.target_type",
      "application_method.type",
    ],
    filters: { id: promotions.map((promotion) => promotion.id) },
  })
  const onDelivery = saved.flatMap((promotion) => fixedDeliveryDiscount(promotion) ?? [])
  if (onDelivery.length > 0) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `${onDelivery.join("; ")}. Medusa takes that off before GST, so the shopper would get more ` +
        `off than it says: use Percentage instead, where 100 is free delivery (Admin, Promotions)`
    )
  }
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

createPromotionsWorkflow.hooks.promotionsCreated(refuseUncountableDiscounts)
updatePromotionsWorkflow.hooks.promotionsUpdated(refuseUncountableDiscounts)
