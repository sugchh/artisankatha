import { codBagOffer } from "@artisankatha/shared"
import type { BigNumberInput, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { Refusal } from "./errors"
import { paiseOf } from "./money"

/** A bag as the cash rule and the delivery check read it: its total, and each line's piece. */
export type Bag = Readonly<{
  /** What the order comes to, delivery included, in paise. */
  amount_paise: number
  pieces: readonly Readonly<{ cod_eligible: boolean; dispatch_days_max: number | null }>[]
}>

/** What Query answers for the bag's fields. */
type CartRow = {
  total: BigNumberInput
  items: {
    product?: {
      product_details?: { cod_eligible: boolean; dispatch_days_max: number | null } | null
    } | null
  }[]
}

/**
 * The bag of a cart, read from the cart itself, with each piece's saved facts (ADR 0111). A piece
 * with none takes no cash, as the old store's rule has it, and states no dispatch lead time: the
 * publish gate keeps such a piece out of the shop (ADR 0114), so only a bag filled before its facts
 * went holds one.
 */
export async function readBag(scope: MedusaContainer, cartId: string): Promise<Bag> {
  const { data } = await scope.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "cart",
    fields: [
      "total",
      "items.product.product_details.cod_eligible",
      "items.product.product_details.dispatch_days_max",
    ],
    filters: { id: cartId },
  })
  const cart = data[0] as CartRow | undefined
  if (!cart) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Cart with id: ${cartId} was not found`)
  }
  return {
    amount_paise: paiseOf(cart.total),
    pieces: cart.items.map(({ product }) => ({
      cod_eligible: product?.product_details?.cod_eligible ?? false,
      dispatch_days_max: product?.product_details?.dispatch_days_max ?? null,
    })),
  }
}

/**
 * Refuses a cash order of this cart with the shared rule's reason (ADR 0100). The rule reads the
 * cart itself, since the reads of the cart before it hold no facts.
 */
export async function refuseCash(scope: MedusaContainer, cartId: string): Promise<void> {
  const verdict = codBagOffer(await readBag(scope, cartId))
  if (!verdict.eligible) throw new Refusal(verdict.reason)
}
