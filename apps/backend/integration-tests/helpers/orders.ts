import { randomUUID } from "node:crypto"

import {
  BUSINESS,
  CLIENT_IP_HEADER,
  TURNSTILE_TOKEN_HEADER,
  toPaise,
  type PaymentProvider,
  type ShipmentBodyInput,
} from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { createOrderWorkflow, type CreateOrderWorkflowInput } from "@medusajs/medusa/core-flows"

import { checkoutAddress } from "./address"
import { PIECE_PARCEL, type CreatedPiece } from "./catalog"
import { eventsHaveRun } from "./events"
import type { standInRazorpay } from "./razorpay"
import { eventually } from "./ses"
import { clientIp, shopper } from "./shopper"
import { PASSING_TOKEN } from "./turnstile"

// Orders as a shopper places them, the way this store's checkout does: a bag moved to the account
// that signs in, its pieces, its address, a promotion code when a suite gives one, and its delivery
// through Medusa's own routes, then a cash order in one request to the store's own route (ADR
// 0100), or an online payment started on the same route, paid at Razorpay's stand-in and confirmed
// (ADR 0137). Every call carries the account's token, since Medusa answers a cart that has a
// customer to that customer alone (ADR 0098).

/**
 * Where a suite delivers: inside the warehouse's state, across a state line, or to the PIN code
 * whose first AWB request the fake Shiprocket fails for every shipment.
 */
export const DELIVERIES = {
  "700029": { city: "Kolkata", province: "in-wb" },
  "400001": { city: "Mumbai", province: "in-mh" },
  "411001": { city: "Pune", province: "in-mh" },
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
  // An account has three cash orders on their way at the most (ADR 0195). A suite that places more with
  // one account stands for a shopper whose earlier orders arrived, so that limit is out of its way.
  // pay-limits.spec.ts holds the store to the limit, and places its orders itself.
  jest.replaceProperty(BUSINESS.pay_limits, "open_cash_orders", 1_000)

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

  /**
   * Pay pressed on the store's route for a bag of the account whose token `owner` carries: the cart,
   * its total, the attempt it started, and what pays the whole amount at the stand-in and confirms
   * the payment.
   */
  async function pressedPay(
    lines: readonly Line[],
    pin: DeliveryPin,
    owner: Record<string, string>,
    code?: string
  ) {
    if (!razorpay) throw new Error("orderPlacer pays online only with Razorpay's stand-in")
    const { cartId, as, total } = await deliveredBag(lines, pin, owner, code)
    const from = { headers: { ...as.headers, [CLIENT_IP_HEADER]: clientIp() } }
    const body = { provider: "razorpay", total_paise: toPaise(total) }
    const { data: started } = await api.post(`/store/carts/${cartId}/payment-attempts`, body, from)
    const pay = async (details: Readonly<{ created_at?: number }> = {}) => {
      // A payment id of its own, so the stand-in never reads another order's payment for this one.
      // And the order of its own press, though another shopper pressed Pay since.
      const paid = razorpay.pay({
        id: `pay_${randomUUID().replaceAll("-", "").slice(0, 14)}`,
        order_id: started.razorpay.order_id,
        ...details,
      })
      const confirm = `/store/payment-attempts/${started.attempt_id}/confirm`
      const { data: confirmed } = await api.post(confirm, {}, from)
      return { paid, confirmed }
    }
    return { cartId, as, total, started, pay }
  }

  return {
    /**
     * A cash-on-delivery order by the account whose token `owner` carries, with the promotion `code`
     * when there is one; its id.
     */
    async placedCod(
      lines: readonly Line[],
      pin: DeliveryPin,
      owner: Record<string, string>,
      code?: string
    ): Promise<string> {
      const { cartId, as, total } = await deliveredBag(lines, pin, owner, code)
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

    deliveredBag,

    pressedPay,

    /**
     * An order paid online by the account whose token `owner` carries, with the promotion `code`
     * when there is one: Pay pressed on the store's route, the whole amount paid at the stand-in,
     * and the payment confirmed. Its id, its Razorpay order's, and in paise what the checkout
     * showed, what the attempt held and what Razorpay charged.
     */
    async placedPrepaid(
      lines: readonly Line[],
      pin: DeliveryPin,
      owner: Record<string, string>,
      code?: string
    ): Promise<
      Readonly<{
        order_id: string
        razorpay_order_id: string
        shown: number
        held: number
        charged: number
      }>
    > {
      const { total, started, pay } = await pressedPay(lines, pin, owner, code)
      const { paid, confirmed } = await pay()
      if (!confirmed.order) {
        throw new Error(`The payment made no order: the attempt is ${confirmed.status}`)
      }
      return {
        order_id: confirmed.order.id,
        razorpay_order_id: String(paid.order_id),
        shown: toPaise(total),
        held: Number(started.amount_paise),
        charged: paid.amount,
      }
    },

    /**
     * An order whose first making failed just after its payment online was captured, so Medusa
     * cancelled that payment and asked Razorpay to refund it. The shopper, whose token `owner`
     * carries, then paid for the same bag again, online or in cash: the order's id.
     */
    async paidAgain(
      container: MedusaContainer,
      lines: readonly Line[],
      pin: DeliveryPin,
      owner: Record<string, string>,
      provider: PaymentProvider,
      refund: "processed" | "refused"
    ): Promise<string> {
      const { cartId, as, total, started, pay } = await pressedPay(lines, pin, owner)
      razorpay!.refundMode(started.razorpay.order_id, refund)
      const write = jest
        .spyOn(container.resolve(Modules.ORDER), "addOrderTransactions")
        .mockRejectedValueOnce(new Error("Connection terminated unexpectedly"))
      // Medusa's refund ends the attempt (ADR 0190). A refused one leaves it to the store's job.
      const status = refund === "processed" ? "refund_pending" : "settling"
      expect((await pay()).confirmed).toMatchObject({ status, order: null })
      write.mockRestore()
      const { data: again } = await api.post(
        `/store/carts/${cartId}/payment-attempts`,
        { provider, total_paise: toPaise(total) },
        { headers: { ...as.headers, [TURNSTILE_TOKEN_HEADER]: PASSING_TOKEN } }
      )
      if (provider === "razorpay") {
        razorpay!.pay({ id: `pay_Again${cartId.slice(-9)}` })
        const confirm = `/store/payment-attempts/${again.attempt_id}/confirm`
        again.order = (await api.post(confirm, {}, as)).data.order
      }
      await eventsHaveRun()
      return again.order.id
    },
  }
}

/**
 * A draft order as Medusa's own route made one, before the store refused that (ADR 0195): its id.
 */
export async function draftOrder(
  container: MedusaContainer,
  draft: Readonly<{
    region_id: string
    email: string
    items?: readonly Readonly<{ variant_id: string; quantity: number }>[]
    shipping_address?: Readonly<Record<string, string>>
  }>
): Promise<string> {
  // As Medusa's route sends it. The workflow's type asks for a title and a price, and has no draft.
  const input = { ...draft, currency_code: "inr", status: "draft", is_draft_order: true }
  const { result } = await createOrderWorkflow(container).run({
    input: input as unknown as CreateOrderWorkflowInput,
  })
  return result.id
}

/**
 * Create shipment or Resume shipment on an order, as Admin's Order operations dialog posts it
 * (ADR 0141), with the operator's headers: one piece's parcel unless the body names another. The
 * answer, whatever its status.
 */
export function shipOrder(
  api: Api,
  admin: Record<string, string>,
  orderId: string,
  body: Partial<ShipmentBodyInput> = {}
) {
  return api.post(
    `/admin/orders/${orderId}/shipments`,
    { parcel: PIECE_PARCEL, ...body },
    { headers: admin, validateStatus: () => true }
  )
}

/**
 * What an order's transactions record as captured, in rupees: one amount, the whole total, once it
 * is paid. Medusa writes them after the payment's capture.
 */
export async function recordedCaptures(
  container: MedusaContainer,
  orderId: string
): Promise<number[]> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: ["transactions.reference", "transactions.amount"],
    filters: { id: orderId },
  })
  // Typed by hand: the check runs without Medusa's generated types too.
  const order = data[0] as unknown as
    { transactions?: ({ reference?: string | null; amount: unknown } | null)[] | null } | undefined
  return (order?.transactions ?? []).flatMap((one) =>
    one?.reference === "capture" ? [Number(one.amount)] : []
  )
}

/**
 * Waits until a delivered cash order records the capture of its cash, which the store makes after
 * Mark as delivered answers (ADR 0141), so the capture never meets the next case's database.
 */
export async function capturedOnDelivery(
  container: MedusaContainer,
  orderId: string
): Promise<void> {
  await eventually(async () => (await recordedCaptures(container, orderId)).length > 0)
}
