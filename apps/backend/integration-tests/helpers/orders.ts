import { randomUUID } from "node:crypto"

import { CLIENT_IP_HEADER, TURNSTILE_TOKEN_HEADER, toPaise } from "@artisankatha/shared"

import { checkoutAddress } from "./address"
import type { CreatedPiece } from "./catalog"
import type { standInRazorpay } from "./razorpay"
import { clientIp, shopper } from "./shopper"
import { PASSING_TOKEN } from "./turnstile"

// Orders as a shopper places them, the way this store's checkout does: a bag moved to the account
// that signs in, its pieces, its address, a promotion code when a suite gives one, and its delivery
// through Medusa's own routes, then a cash order in one request to the store's own route (ADR
// 0100), or an online payment started on the same route, paid at Razorpay's stand-in and confirmed
// (ADR 0137). Every call carries the account's token, since Medusa answers a cart that has a
// customer to that customer alone (ADR 0098).

/** Where a suite delivers: inside the warehouse's state, or across a state line. */
export const DELIVERIES = {
  "700029": { city: "Kolkata", province: "in-wb" },
  "400001": { city: "Mumbai", province: "in-mh" },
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
  /**
   * A bag of the account whose token `owner` carries, delivered to `pin`, with the promotion `code`
   * when there is one: its id and total.
   */
  async function deliveredBag(
    lines: readonly Line[],
    pin: DeliveryPin,
    owner: Record<string, string>,
    code?: string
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
    if (code) {
      const applied = await api.post(
        `/store/carts/${cartId}/promotions`,
        { promo_codes: [code] },
        { ...as, validateStatus: () => true }
      )
      if (applied.status !== 200) {
        throw new Error(
          `The promotion ${code} answered ${applied.status}: ${applied.data?.message}`
        )
      }
    }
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
     * An order paid online by the account whose token `owner` carries, with the promotion `code`
     * when there is one: Pay pressed on the store's route, the whole amount paid at the stand-in,
     * and the payment confirmed. Its id, and in paise what the checkout showed, what the attempt
     * held and what Razorpay charged.
     */
    async placedPrepaid(
      lines: readonly Line[],
      pin: DeliveryPin,
      owner: Record<string, string>,
      code?: string
    ): Promise<Readonly<{ order_id: string; shown: number; held: number; charged: number }>> {
      if (!razorpay) throw new Error("orderPlacer pays online only with Razorpay's stand-in")
      const { cartId, as, total } = await deliveredBag(lines, pin, owner, code)
      const from = { headers: { ...as.headers, [CLIENT_IP_HEADER]: clientIp() } }
      const body = { provider: "razorpay", total_paise: toPaise(total) }
      const { data: started } = await api.post(
        `/store/carts/${cartId}/payment-attempts`,
        body,
        from
      )
      // A payment id of its own, so the stand-in never reads another order's payment for this one.
      const paid = razorpay.pay({ id: `pay_${randomUUID().replaceAll("-", "").slice(0, 14)}` })
      const confirm = `/store/payment-attempts/${started.attempt_id}/confirm`
      const { data: confirmed } = await api.post(confirm, {}, from)
      if (!confirmed.order) {
        throw new Error(`The payment made no order: the attempt is ${confirmed.status}`)
      }
      return {
        order_id: confirmed.order.id,
        shown: toPaise(total),
        held: Number(started.amount_paise),
        charged: paid.amount,
      }
    },
  }
}
