import { OrderViewResponse, type OrderViewDTO } from "@artisankatha/shared"
import { cache } from "react"

import { orderPagePath } from "@/lib/confirming"
import { readBagOrder } from "@/lib/data/attempt"
import { sessionHeaders, type Bearer } from "@/lib/data/session"
import { readCartId, readOrderToken, readSessionToken } from "@/lib/medusa/cookies"
import {
  OPENING_DEADLINE_MS,
  isNotFound,
  isUnauthorized,
  orderLinkPath,
  readStore,
  readStorePdf,
  storePath,
} from "@/lib/medusa/request"
import { isOrderLinkToken, lastOrderSentence } from "@/lib/order"
import { reportFailure } from "@/lib/report"

// A Medusa order's id: "order_" and 26 capital letters and digits.
const ORDER_ID = /^order_[0-9A-Z]{26}$/

/** No session the backend accepts: the page asks Sign in to look at the session again. */
export const SIGNED_OUT = "signed-out"

/**
 * The signed-in shopper's order with this id, as the backend's order view answers it (ADR 0101);
 * null when their account has no such order; or SIGNED_OUT without a session the backend accepts.
 * Another account's order and an id that names none answer alike.
 */
export const readOrderView = cache(
  async (id: string): Promise<OrderViewDTO | null | typeof SIGNED_OUT> => {
    const token = await readSessionToken()
    if (!token) return SIGNED_OUT
    if (!ORDER_ID.test(id)) return null
    try {
      const bearer = { authorization: `Bearer ${token}` }
      const path = storePath`/store/customers/me/orders/${id}`
      return await readStore(OrderViewResponse, path, {}, bearer)
    } catch (error) {
      if (isNotFound(error)) return null
      // Medusa no longer accepts this token, so nobody is signed in.
      if (isUnauthorized(error)) return SIGNED_OUT
      throw error
    }
  }
)

/** The shopper's last order as the empty bag names it: what it says, and the order's page. */
export type LastOrder = Readonly<{ sentence: string; href: string }>

/**
 * The order that the bag of this browser's cookie became, while the empty bag still names it (ADR 0203):
 * the browser was closed before it showed that order, as at the bank. Null when nobody is signed in, and
 * for a bag that is no order of the shopper's.
 *
 * The bag's page opens all the same while the store can't say, as when something still has the bag: a read
 * that fails is reported and names none, and the page waits for no longer than it does for its bag.
 */
export async function readLastOrder(): Promise<LastOrder | null> {
  const [cartId, as] = await Promise.all([readCartId(), sessionHeaders()])
  if (!cartId || !as) return null
  const found = lastOrderOf(cartId, as).catch((error: unknown) => {
    reportFailure("last_order_unread", error)
    return null
  })
  const late = new Promise<null>((resolve) => setTimeout(resolve, OPENING_DEADLINE_MS, null))
  return Promise.race([found, late])
}

/** Both reads answer the shopper whose bag and whose order it is, and nobody else (ADRs 0098 and 0101). */
async function lastOrderOf(cartId: string, as: Bearer): Promise<LastOrder | null> {
  const { order } = await readBagOrder(cartId, as)
  if (!order) return null
  const view = await readOrderView(order.id)
  if (!view || view === SIGNED_OUT) return null
  const sentence = lastOrderSentence(view, new Date())
  return sentence === null ? null : { sentence, href: orderPagePath(order.id) }
}

// The order an order link's token names, through the backend's order-links route, where the token
// alone opens the order (ADR 0145). A token the backend refuses reads as no order, and a text that
// isn't a token's shape asks nothing.

/** The order a token names, or null for a token the backend refuses. */
export async function readOrderViewByToken(token: string): Promise<OrderViewDTO | null> {
  if (!isOrderLinkToken(token)) return null
  try {
    return await readStore(OrderViewResponse, orderLinkPath(token))
  } catch (error) {
    if (isNotFound(error)) return null
    throw error
  }
}

/** The order the order cookie names, or null without the cookie or for a token the backend refuses. */
export const readOrderViewFromCookie = cache(async (): Promise<OrderViewDTO | null> => {
  const token = await readOrderToken()
  return token ? readOrderViewByToken(token) : null
})

/**
 * The invoice's PDF of the order a token names, as the backend answers it, its body not yet read.
 * Null for whatever the backend refuses: a token it no longer takes, an order with no invoice yet.
 */
export async function readOrderInvoice(token: string): Promise<Response | null> {
  return isOrderLinkToken(token) ? readStorePdf(orderLinkPath(token, "invoice")) : null
}
