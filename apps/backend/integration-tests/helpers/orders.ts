import { randomUUID } from "node:crypto"

import { CLIENT_IP_HEADER, RAZORPAY, TURNSTILE_TOKEN_HEADER, toPaise } from "@artisankatha/shared"

import { checkoutAddress } from "./address"
import type { CreatedPiece } from "./catalog"
import type { standInRazorpay } from "./razorpay"
import { clientIp, shopper } from "./shopper"
import { PASSING_TOKEN } from "./turnstile"

// Orders as a shopper places them, the way this store's checkout does: a bag moved to the account
// that signs in, its pieces, its address and its delivery through Medusa's own routes, then a cash
// order in one request to the store's own route (ADR 0100), or an online payment through Medusa's
// own session with Razorpay's stand-in and the cart completed (ADR 0010). Every call carries the
// account's token, since Medusa answers a cart that has a customer to that customer alone (ADR
// 0098).

/** Where a suite delivers. */
export const DELIVERIES = {
  "700029": { city: "Kolkata", province: "in-wb" },
} as const

export type DeliveryPin = keyof typeof DELIVERIES

export type Line = Readonly<{ piece: CreatedPiece; quantity?: number }>

/** The booted backend's HTTP client, as the test runner hands it to a suite. */
type Api = Readonly<{
  get: (path: string, config?: object) => Promise<{ status: number; data: any }>
  post: (path: string, body?: unknown, config?: object) => Promise<{ status: number; data: any }>
}>

export type OrderPlacerDeps = Readonly<{
  api: Api
  /** The storefront's publishable key header. */
  headers: Record<string, string>
  regionId: string
  /** Razorpay's stand-in, for a suite that pays online. */
  razorpay?: ReturnType<typeof standInRazorpay>
}>

export type OrderPlacer = ReturnType<typeof orderPlacer>

export function orderPlacer({ api, headers, regionId, razorpay }: OrderPlacerDeps) {
  /** A bag of the account whose token `owner` carries, delivered to `pin`: its id and total. */
  async function deliveredBag(
    lines: readonly Line[],
    pin: DeliveryPin,
    owner: Record<string, string>
  ) {
    // A bag from before Sign in, which signing in moves to the account.
    const { data: created } = await api.post("/store/carts", { region_id: regionId }, { headers })
    const cartId: string = created.cart.id
    const as = { headers: { ...headers, ...owner } }
    await api.post(`/store/carts/${cartId}/customer`, {}, as)
    for (const { piece, quantity } of lines) {
      const line = { variant_id: piece.variant_id, quantity: quantity ?? 1 }
      await api.post(`/store/carts/${cartId}/line-items`, line, as)
    }
    const delivery = checkoutAddress({
      ...DELIVERIES[pin],
      postal_code: pin,
      phone: shopper().phone,
    })
    const addresses = { shipping_address: delivery, billing_address: delivery }
    await api.post(`/store/carts/${cartId}`, addresses, as)
    const { data: listing } = await api.get(`/store/shipping-options?cart_id=${cartId}`, as)
    const method = { option_id: listing.shipping_options[0].id }
    const { data: delivered } = await api.post(
      `/store/carts/${cartId}/shipping-methods`,
      method,
      as
    )
    return { cartId, as, total: Number(delivered.cart.total) }
  }

  return {
    /** A cash-on-delivery order by the account whose token `owner` carries; its id. */
    async placedCod(
      lines: readonly Line[],
      pin: DeliveryPin,
      owner: Record<string, string>
    ): Promise<string> {
      const { cartId, as, total } = await deliveredBag(lines, pin, owner)
      // The total the checkout page shows, as Place order sends it, from an address of its own,
      // with the security check's token (ADR 0135).
      const body = { provider: "cod", total_paise: toPaise(total) }
      const from = {
        headers: {
          ...as.headers,
          [CLIENT_IP_HEADER]: clientIp(),
          [TURNSTILE_TOKEN_HEADER]: PASSING_TOKEN,
        },
      }
      const { data: placed } = await api.post(`/store/carts/${cartId}/payment-attempts`, body, from)
      return placed.order.id
    },

    /**
     * An order paid online by the account whose token `owner` carries: Medusa's own payment
     * session with Razorpay, the whole amount paid at the stand-in, and the cart completed. Its id,
     * and what Razorpay charged, in paise.
     */
    async placedPrepaid(
      lines: readonly Line[],
      pin: DeliveryPin,
      owner: Record<string, string>
    ): Promise<Readonly<{ order_id: string; charged: number }>> {
      if (!razorpay) throw new Error("orderPlacer pays online only with Razorpay's stand-in")
      const { cartId, as } = await deliveredBag(lines, pin, owner)
      const { data: opened } = await api.post("/store/payment-collections", { cart_id: cartId }, as)
      const sessions = `/store/payment-collections/${opened.payment_collection.id}/payment-sessions`
      await api.post(sessions, { provider_id: RAZORPAY }, as)
      // A payment id of its own, so the stand-in never reads another order's payment for this one.
      const paid = razorpay.pay({ id: `pay_${randomUUID().replaceAll("-", "").slice(0, 14)}` })
      const { data: completed } = await api.post(`/store/carts/${cartId}/complete`, {}, as)
      if (!completed.order) {
        throw new Error(`The cart made no order: ${completed.error?.message ?? ""}`)
      }
      return { order_id: completed.order.id, charged: paid.amount }
    },
  }
}
