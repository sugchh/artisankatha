import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { createPromotionsWorkflow, updatePromotionsWorkflow } from "@medusajs/medusa/core-flows"

import { refuseFixedDeliveryDiscounts } from "../../lib/delivery-discounts"
import { fixedDeliveryDiscount, taxExclusiveDiscount } from "../../modules/gst/context"

// The store's prices include GST, and so must a discount on its pieces (ADR 0117). The GST context
// refuses a line whose discount doesn't (piecePricePaise), and an automatic promotion reaches
// every cart it matches, so a promotion that would give one is refused where the operator saves
// it, in Admin, and not at every shopper's cart. These run after Medusa's own create and update
// steps and read the promotions as saved. A new one that takes a fixed amount off the delivery is
// refused there too, since Medusa takes it off before GST, and so more than it says (ADR 0173); an
// update's is refused before Medusa's route (lib/delivery-discounts.ts). Throwing fails the workflow,
// whose compensation deletes a new promotion or puts a changed one back.

type Saved = Readonly<{ promotions: readonly Readonly<{ id: string }>[] }>
type Running = Readonly<{ container: MedusaContainer }>

async function readSaved({ promotions }: Saved, { container }: Running) {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "promotion",
    fields: [
      "code",
      "is_tax_inclusive",
      "application_method.target_type",
      "application_method.type",
    ],
    filters: { id: promotions.map((promotion) => promotion.id) },
  })
  return data
}

function refuseTaxExclusive(saved: Awaited<ReturnType<typeof readSaved>>): void {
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

createPromotionsWorkflow.hooks.promotionsCreated(async (created, running) => {
  const saved = await readSaved(created, running)
  refuseFixedDeliveryDiscounts(saved.flatMap((promotion) => fixedDeliveryDiscount(promotion) ?? []))
  refuseTaxExclusive(saved)
})
updatePromotionsWorkflow.hooks.promotionsUpdated(async (updated, running) => {
  refuseTaxExclusive(await readSaved(updated, running))
})
