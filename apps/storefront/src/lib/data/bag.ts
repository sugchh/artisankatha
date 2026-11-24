import { FetchError } from "@medusajs/js-sdk"

import { toBag, type Bag } from "@/lib/bag"
import { readCartId } from "@/lib/medusa/cookies"
import { medusa } from "@/lib/medusa/sdk"

/** What a bag reads from a cart. Every read and every write asks Medusa for these fields only. */
export const CART_FIELDS = [
  "id",
  "completed_at",
  "item_total",
  "items.id",
  "items.variant_id",
  "items.product_handle",
  "items.product_title",
  "items.title",
  "items.quantity",
  "items.unit_price",
  "items.total",
].join(",")

/** The shopper's bag, or null when the cookie names no open cart. */
export async function readBag(): Promise<Bag | null> {
  const id = await readCartId()
  if (!id) return null
  try {
    const { cart } = await medusa().store.cart.retrieve(id, { fields: CART_FIELDS })
    return cart.completed_at ? null : toBag(cart)
  } catch (error) {
    // Medusa no longer has this cart, so the shopper has no bag.
    if (error instanceof FetchError && error.status === 404) return null
    throw error
  }
}
