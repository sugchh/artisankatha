import { STORE_FIELDS } from "@artisankatha/shared"
import { cache } from "react"
import { z } from "zod"

import { StoreCart, toBag, type Bag } from "@/lib/bag"
import { StoreCheckout } from "@/lib/checkout"
import { sessionHeaders, type Bearer } from "@/lib/data/session"
import { readCartId } from "@/lib/medusa/cookies"
import { isNotFound, readStore, storePath } from "@/lib/medusa/request"
import { reportFailure } from "@/lib/report"

/** A cart path the storefront may ask Medusa for: one the shared contract lists (ADR 0136). */
export type CartPath = (typeof STORE_FIELDS.carts)[number]

/** What a bag reads from a cart. Every read and every write asks Medusa for these fields only. */
export const CART_FIELDS = (
  [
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
  ] satisfies CartPath[]
).join(",")

/**
 * What the Store API's cart answers, as far as the store reads it: the bag's part and the
 * checkout's. The checkout's comes only when a read asks for its fields.
 */
const CartAnswer = z.object({
  cart: z.object({
    ...StoreCart.shape,
    ...StoreCheckout.shape,
    completed_at: z.string().nullish(),
  }),
})

/**
 * The cart that the cookie names, open or already an order, with the bag's fields and any more
 * asked for, or null. The read carries the session's token, or the one given, since a cart with a
 * customer answers no other.
 */
async function readStoredCart(more: readonly string[] = [], as?: Bearer) {
  const id = await readCartId()
  if (!id) return null
  try {
    const fields = [CART_FIELDS, ...more].join(",")
    const path = storePath`/store/carts/${id}`
    const { cart } = await readStore(CartAnswer, path, { fields }, as ?? (await sessionHeaders()))
    return cart
  } catch (error) {
    // Medusa no longer has this cart, or it is another customer's: the shopper has no bag.
    if (isNotFound(error)) return null
    throw error
  }
}

/** The open cart that the cookie names, or null: a cart that is an order is no bag. */
export async function readCart(more: readonly string[] = [], as?: Bearer) {
  const cart = await readStoredCart(more, as)
  return cart?.completed_at ? null : cart
}

/** The id of the cart that the cookie names once it is an order, or null. */
export async function readOrderedBagId(): Promise<string | null> {
  const cart = await readStoredCart()
  return cart?.completed_at ? cart.id : null
}

/**
 * The shopper's bag, or null when the cookie names no open cart. React's cache keeps the answer for
 * the rest of one server render, so the header's count and the page read the cart once.
 */
export const readBag = cache(async (): Promise<Bag | null> => {
  const cart = await readCart()
  return cart && toBag(cart)
})

/**
 * The bag for the header's count: a read that fails is reported and reads as no bag, so the count
 * goes and the page stays.
 */
export async function readBagOrNone(): Promise<Bag | null> {
  try {
    return await readBag()
  } catch (error) {
    reportFailure("bag_read_failed", error)
    return null
  }
}
