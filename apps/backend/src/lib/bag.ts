import type { AddressBody } from "@artisankatha/shared"
import type { BigNumberInput } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"

import { deliveryAddressOf } from "./addresses"
import { paiseOf } from "./money"
import type { Query } from "./warehouse"

/** A piece in the bag, by its saved facts: whether it takes cash, and its longest dispatch lead time. */
export type BagPiece = Readonly<{ cod_eligible: boolean; dispatch_days_max: number | null }>

/**
 * A bag as the cash rule, the delivery check and the start of a payment read it: its total, each
 * line's piece, and its delivery address.
 */
export type Bag = Readonly<{
  /** What the order comes to, delivery included, in paise. */
  amount_paise: number
  pieces: readonly BagPiece[]
  /** The delivery address as the checkout writes it, or null while the cart holds none (ADR 0099). */
  address: AddressBody | null
}>

/** What Query answers for the bag's fields. */
type CartRow = {
  total: BigNumberInput
  shipping_address?: Record<string, unknown> | null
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
 * went holds one. Its address is read once, by the shared rule, so no PIN code off the rule goes on
 * to the courier.
 */
export async function readBag(query: Query, cartId: string): Promise<Bag> {
  const { data } = await query.graph({
    entity: "cart",
    fields: [
      "total",
      "shipping_address.*",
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
    address: deliveryAddressOf(cart.shipping_address),
  }
}
