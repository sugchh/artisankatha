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

/** The open cart that the cookie names, with the bag's fields and any more asked for, or null. */
export async function readCart(more: readonly string[] = []) {
  const id = await readCartId()
  if (!id) return null
  try {
    const fields = [CART_FIELDS, ...more].join(",")
    const { cart } = await medusa().store.cart.retrieve(id, { fields })
    return cart.completed_at ? null : cart
  } catch (error) {
    // Medusa no longer has this cart, so the shopper has no bag.
    if (error instanceof FetchError && error.status === 404) return null
    throw error
  }
}

/** The shopper's bag, or null when the cookie names no open cart. */
export async function readBag(): Promise<Bag | null> {
  const cart = await readCart()
  return cart && toBag(cart)
}
