import { PaymentAttemptResponse, STORE_FIELDS } from "@artisankatha/shared"
import { headers } from "next/headers"
import { connection } from "next/server"
import { cache } from "react"
import { z } from "zod"

import { StoreCart, toBag, type Bag } from "@/lib/bag"
import { StoreCheckout } from "@/lib/checkout"
import { sessionHeaders, type Bearer } from "@/lib/data/session"
import { isUnauthorized, noneOnceEnded } from "@/lib/ended-session"
import { readCartId } from "@/lib/medusa/cookies"
import { isNotFound, openStore, readStore, storePath } from "@/lib/medusa/request"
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

/** What the backend answers as a page opens: the cart, and its attempt whose payment is there (ADR 0196). */
const OpenedCartAnswer = CartAnswer.extend({ paid_attempt: PaymentAttemptResponse.optional() })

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
export async function readOrderedBagId(as?: Bearer): Promise<string | null> {
  const cart = await readStoredCart([], as)
  return cart?.completed_at ? cart.id : null
}

/** Which bag a read answers: as it stands, or brought to today's prices first, as its page opens. */
export type BagAsOf = "today" | undefined

/**
 * The open cart that the cookie names, as readCart answers it, at today's prices (ADR 0194): the backend
 * brings a bag that nobody is paying for up to date and answers it. /bag and /checkout read it so as they
 * open. When that fails, or takes longer than a page may wait, the cart is read as it stands: Pay says a
 * total that moved all the same.
 *
 * Asked for the `payment` too, as the checkout asks, it names the attempt whose payment Razorpay has while
 * no order is made of it yet (ADR 0196): nobody is to pay for that bag again. While Razorpay is slow or
 * away it names none, and Pay finds the payment.
 *
 * It can write, so it waits for a request first, which a link's prefetch never makes, and leaves a page
 * that the browser only fetches ahead as it is. A robot has no cookie, and so no cart.
 */
export async function openCart(
  more: readonly string[] = [],
  { payment = false }: Readonly<{ payment?: boolean }> = {}
) {
  const asItStands = async () => ({ cart: await readCart(more), paidAttempt: null })
  await connection()
  const id = await readCartId()
  if (!id) return { cart: null, paidAttempt: null }
  if ((await headers()).get("sec-purpose")?.startsWith("prefetch")) return asItStands()
  try {
    const query = { fields: [CART_FIELDS, ...more].join(","), ...(payment && { payment: "true" }) }
    const path = storePath`/store/carts/${id}/today`
    const opened = await openStore(OpenedCartAnswer, path, query, await sessionHeaders())
    const { cart, paid_attempt } = opened
    return {
      cart: cart.completed_at ? null : cart,
      paidAttempt: paid_attempt?.attempt_id ?? null,
    }
  } catch (error) {
    if (isNotFound(error)) return { cart: null, paidAttempt: null }
    // The session is over, and the bag as it stands is refused alike.
    if (isUnauthorized(error)) throw error
    reportFailure("bag_open_failed", error)
    return asItStands()
  }
}

/**
 * The shopper's bag, or null when the cookie names no open cart. React's cache keeps the answer for
 * the rest of one server render, so the header's count and the page read the cart once. The bag's own page
 * reads it as of today, beside the header's read, whose count no price changes.
 */
export const readBag = cache(async (asOf?: BagAsOf): Promise<Bag | null> => {
  const cart = asOf === "today" ? (await openCart()).cart : await readCart()
  return cart && toBag(cart)
})

/**
 * The bag for the header's count: a read that fails is reported and reads as no bag, so the count
 * goes and the page stays. One that a session of the past is refused is no failure (ADR 0217).
 */
export async function readBagOrNone(): Promise<Bag | null> {
  try {
    return await readBag().catch(noneOnceEnded)
  } catch (error) {
    reportFailure("bag_read_failed", error)
    return null
  }
}
