import { z } from "zod"

import { StoreCart, toBag, type Bag } from "@/lib/bag"
import { StoreCheckout } from "@/lib/checkout"
import { readCartId } from "@/lib/medusa/cookies"
import { isNotFound, readStore, storePath } from "@/lib/medusa/request"
import { StorePaymentCart } from "@/lib/payment"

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

/**
 * What the Store API's cart answers, as far as the store reads it: the bag's part, the checkout's
 * and the payment's. The last two come only when a read asks for their fields.
 */
const CartAnswer = z.object({
  cart: z.object({
    ...StoreCart.shape,
    ...StoreCheckout.shape,
    ...StorePaymentCart.shape,
    completed_at: z.string().nullish(),
  }),
})

/** The open cart that the cookie names, with the bag's fields and any more asked for, or null. */
export async function readCart(more: readonly string[] = []) {
  const id = await readCartId()
  if (!id) return null
  try {
    const fields = [CART_FIELDS, ...more].join(",")
    const { cart } = await readStore(CartAnswer, storePath`/store/carts/${id}`, { fields })
    return cart.completed_at ? null : cart
  } catch (error) {
    // Medusa no longer has this cart, so the shopper has no bag.
    if (isNotFound(error)) return null
    throw error
  }
}

/** The shopper's bag, or null when the cookie names no open cart. */
export async function readBag(): Promise<Bag | null> {
  const cart = await readCart()
  return cart && toBag(cart)
}
