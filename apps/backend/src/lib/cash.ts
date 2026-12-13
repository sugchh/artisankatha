import { ProductDetailsV1, codBagOffer } from "@artisankatha/shared"
import type { BigNumberInput, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { Refusal } from "./errors"
import { paiseOf } from "./money"

/** What the cash rule reads of a cart: its total, and each line's piece with its saved facts. */
type CashCart = {
  total: BigNumberInput
  items: { product?: { product_details?: { cod_eligible: boolean } | null } | null }[]
}

/** The facts of a piece that has none saved yet. */
const NO_FACTS = ProductDetailsV1.parse({})

/**
 * Refuses a cash order of this cart with the shared rule's reason (ADR 0100). The rule reads the
 * cart itself, since the reads of the cart before it hold no facts. Each piece answers by its saved
 * facts (ADR 0111). A piece with none yet takes the facts' default, cash allowed, as the catalogue
 * route reads it, until the publish gate keeps such a piece out of the shop.
 */
export async function refuseCash(scope: MedusaContainer, cartId: string): Promise<void> {
  const { data } = await scope.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "cart",
    fields: ["total", "items.product.product_details.cod_eligible"],
    filters: { id: cartId },
  })
  const cart = data[0] as CashCart | undefined
  if (!cart) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Cart with id: ${cartId} was not found`)
  }
  const pieces = cart.items.map((item) => ({
    cod_eligible: item.product?.product_details?.cod_eligible ?? NO_FACTS.cod_eligible,
  }))
  const verdict = codBagOffer({ pieces, amount_paise: paiseOf(cart.total) })
  if (!verdict.eligible) throw new Refusal(verdict.reason)
}
