import { paise, toPaise, type Paise } from "@artisankatha/shared"
import { z } from "zod"

import { isCartId } from "@/lib/bag"
import type { CartPath } from "@/lib/data/bag"
import { sessionHeaders, type Bearer } from "@/lib/data/session"
import { StoreOption, toDelivery, type Delivery } from "@/lib/delivery"
import { readCartId } from "@/lib/medusa/cookies"
import { isNotFound, readStore, storePath } from "@/lib/medusa/request"
import { medusa } from "@/lib/medusa/sdk"
import { reportFailure } from "@/lib/report"

/** What the Store API answers for a cart's ways to deliver, as far as the store reads it. */
const ShippingOptions = z.object({ shipping_options: z.array(StoreOption) })

/** A cart's own sums, in rupees, with the delivery that they count and what would pay for them. */
const StoreSums = z.object({
  cart: z.object({
    item_total: z.number(),
    total: z.number(),
    shipping_methods: z
      .array(z.object({ shipping_option_id: z.string().nullish(), amount: z.number() }))
      .nullish(),
    payment_collection: z
      .object({ payment_sessions: z.array(z.object({ id: z.string() })).nullish() })
      .nullish(),
  }),
})

type StoreSums = z.infer<typeof StoreSums>["cart"]

const SUMS_FIELDS = (
  [
    "id",
    "item_total",
    "total",
    "shipping_methods.shipping_option_id",
    "shipping_methods.amount",
    "payment_collection.payment_sessions.id",
  ] satisfies CartPath[]
).join(",")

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
 *
 * Its fee is what the cart's own total adds to its pieces (ADR 0194). A promotion can take it down,
 * and only the cart knows, so the pieces and the fee add up to the total that Pay asks for, to the
 * paisa. The way to deliver names its price before any promotion.
 */
export async function deliveryOf(cart_id: string): Promise<Delivery | null> {
  // Only a cart id goes into the query, whoever calls.
  if (!isCartId(cart_id)) return null
  try {
    // The route answers each option whole, its prices and their rules too, whatever fields asks.
    const options = storePath`/store/shipping-options`
    const cart = storePath`/store/carts/${cart_id}`
    const as = await sessionHeaders()
    const [{ shipping_options }, sums] = await Promise.all([
      readStore(ShippingOptions, options, { cart_id }),
      readStore(StoreSums, cart, { fields: SUMS_FIELDS }, as),
    ])
    const [option] = shipping_options
    const delivery = toDelivery(shipping_options)
    if (!option || !delivery) return null
    const held = sums.cart.shipping_methods?.find(
      ({ shipping_option_id }) => shipping_option_id === option.id
    )
    // Medusa ends a payment whose bag comes to another total. So a bag that Pay was pressed for keeps
    // the price it was held at, whichever tab reads it: the next press of Pay gives it the new one.
    const isBeingPaid = Boolean(sums.cart.payment_collection?.payment_sessions?.length)
    const holdsIt = held && (held.amount === option.amount || isBeingPaid)
    if (holdsIt) return { ...delivery, fee: feeOf(sums.cart) }
    return { ...delivery, fee: (await feeOnceGiven(cart_id, option.id, as)) ?? delivery.fee }
  } catch (error) {
    // Medusa no longer has this cart.
    if (isNotFound(error)) return null
    throw error
  }
}

/** What a cart's total adds to its pieces. */
function feeOf({ item_total, total }: StoreSums): Paise {
  return paise(toPaise(total) - toPaise(item_total))
}

/**
 * The fee of a cart once it holds this way to deliver: a new bag has none, and one keeps the price it
 * was given when its pieces, or the operator, have moved it since. Medusa counts the delivery from
 * then on, through every change to the bag. Null when the cart couldn't be given it, as while another
 * tab changes the bag: the page then shows the price before any promotion, and Pay says if it moved.
 */
async function feeOnceGiven(cart_id: string, option_id: string, as?: Bearer) {
  try {
    const { cart } = medusa().store
    const answer = await cart.addShippingMethod(cart_id, { option_id }, { fields: SUMS_FIELDS }, as)
    return feeOf(StoreSums.parse(answer).cart)
  } catch (error) {
    reportFailure("bag_delivery_unwritten", error)
    return null
  }
}
