import { z } from "zod"

import { isCartId } from "@/lib/bag"
import { StoreOption, toDelivery, type Delivery } from "@/lib/delivery"
import { readCartId } from "@/lib/medusa/cookies"
import { isNotFound, readStore, storePath } from "@/lib/medusa/request"

/** What the Store API answers for a cart's ways to deliver, as far as the store reads it. */
const ShippingOptions = z.object({ shipping_options: z.array(StoreOption) })

/**
 * How Medusa delivers the cart that the cookie names, and from what sum it is free, or null when
 * there is no cart or Medusa offers no way to deliver it.
 */
export async function readDelivery(): Promise<Delivery | null> {
  const cart_id = await readCartId()
  return cart_id ? deliveryOf(cart_id) : null
}

/**
 * How Medusa delivers a cart, by its id: the bag page's, through the cookie, and the cart an add
 * has just written to, before the cookie names it. Null when Medusa no longer has the cart or
 * offers no way to deliver it.
 */
export async function deliveryOf(cart_id: string): Promise<Delivery | null> {
  // Only a cart id goes into the query, whoever calls.
  if (!isCartId(cart_id)) return null
  try {
    // The route answers each option whole, its prices and their rules too, whatever fields asks.
    const path = storePath`/store/shipping-options`
    const { shipping_options } = await readStore(ShippingOptions, path, { cart_id })
    return toDelivery(shipping_options)
  } catch (error) {
    // Medusa no longer has this cart.
    if (isNotFound(error)) return null
    throw error
  }
}
