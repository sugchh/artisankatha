import { createHmac } from "node:crypto"

import type { RazorpayPayment } from "../../src/modules/razorpay/client"

const API = "https://api.razorpay.com/v1"

type Order = {
  id: string
  amount: number
  currency: string
  receipt: string
  status: string
  notes: Record<string, string>
}
type Payment = RazorpayPayment & { email: string }
// A refund as Razorpay sends it: the bank's reference sits in its acquirer's data.
type Refund = {
  id: string
  payment_id: string
  amount: number
  receipt: string
  status: "processed"
  acquirer_data: { arn: string | null }
}

/** What a webhook delivery is: its bytes as Razorpay signed them, and its headers. */
export type Delivery = Readonly<{ body: string; headers: Record<string, string> }>

/**
 * A Razorpay for the tests. It answers the store's requests in place of the network, and it
 * remembers each one. A request for any other address fails the test, but for the security check's
 * calls and a Google sign-in's, which go on to the fake Cloudflare and the fake Google.
 */
export function standInRazorpay() {
  const orders: Order[] = []
  let payments: Payment[] = []
  let refunds: Refund[] = []
  let meanwhile: (() => Promise<void>) | null = null
  const asked: { call: string; body: Record<string, unknown> }[] = []

  function newOrder({ amount, receipt, notes }: Record<string, unknown>): Order {
    const id = `order_Test${orders.length + 1}`
    const order = { id, amount: Number(amount), currency: "INR", receipt: String(receipt) }
    orders.push({ ...order, status: "created", notes: notes as Record<string, string> })
    return orders[orders.length - 1]
  }

  function newRefund(payment_id: string, { amount, receipt }: Record<string, unknown>): Refund {
    const id = `rfnd_Test${refunds.length + 1}`
    const refund = { id, payment_id, amount: Number(amount), receipt: String(receipt) }
    refunds.push({ ...refund, status: "processed", acquirer_data: { arn: null } })
    return refunds[refunds.length - 1]
  }

  function answer(call: string, body: Record<string, unknown>): object | null {
    if (call === "POST /orders") return newOrder(body)
    const [method, what, id, detail] = call.split(/ \/|\//)
    if (what === "orders" && detail === "payments") return { items: payments }
    if (what === "orders") return orders.find((order) => order.id === id) ?? null
    const payment = payments.find((made) => made.id === id)
    if (!payment) return null
    if (detail === "refunds") return { items: refunds.filter((made) => made.payment_id === id) }
    if (detail === "refund") return newRefund(payment.id, body)
    if (method === "POST" && detail === "capture")
      return Object.assign(payment, { status: "captured" })
    return payment
  }

  // The security check's calls go on to the fake Cloudflare that the HTTP tests start (ADR 0135),
  // and a Google sign-in's to the fake Google beside it, where helpers/google.ts sends them (ADR
  // 0134).
  const passOn = globalThis.fetch
  const cloudflare = process.env.TURNSTILE_API_BASE_URL
  const fakes = cloudflare ? [cloudflare, new URL("/google/", cloudflare).href] : []
  globalThis.fetch = async (input, init) => {
    const url = String(input)
    if (fakes.some((fake) => url.startsWith(fake))) return passOn(input, init)
    if (!url.startsWith(API)) throw new Error(`The tests don't expect a request to ${url}`)
    const call = `${init?.method} ${url.slice(API.length)}`
    const body = init?.body ? JSON.parse(String(init.body)) : {}
    asked.push({ call, body })
    if (call === "POST /orders" && meanwhile) {
      const race = meanwhile
      meanwhile = null
      await race()
    }
    const found = answer(call, body)
    return Response.json(found ?? { error: { code: "BAD_REQUEST_ERROR" } }, {
      status: found ? 200 : 400,
    })
  }

  return {
    asked,
    /**
     * The shopper pays in Razorpay's window: the last order, or the one `order_id` names, its whole
     * amount unless a test says less.
     */
    pay(details: Partial<Payment> = {}) {
      const named = orders.find(({ id }) => id === details.order_id)
      const order = named ?? orders[orders.length - 1]
      const payment: Payment = {
        id: `pay_Test${payments.length + 1}`,
        order_id: order.id,
        amount: order.amount,
        currency: order.currency,
        status: "captured",
        method: "upi",
        created_at: 1_790_000_000 + payments.length,
        notes: {},
        email: "asha@example.com",
        ...details,
      }
      payments.push(payment)
      return payment
    },
    /**
     * The delivery Razorpay sends about the last order: an event, its payload, and the signature of
     * those bytes with the webhook's secret. `order.paid` carries the order and its payment, and a
     * payment's own events carry the payment alone.
     */
    deliver(event: string, secret = String(process.env.RAZORPAY_WEBHOOK_SECRET)): Delivery {
      const order = orders[orders.length - 1]
      const payment = payments.filter(({ order_id }) => order_id === order.id).at(-1)
      const paid = { ...order, entity: "order", status: "paid", amount_paid: order.amount }
      const payload = {
        payment: { entity: { ...payment, entity: "payment" } },
        ...(event === "order.paid" && { order: { entity: paid } }),
      }
      const contains = Object.keys(payload)
      const body = JSON.stringify({
        entity: "event",
        account_id: "acc_Test1",
        event,
        contains,
        payload,
      })
      const signature = createHmac("sha256", secret).update(body).digest("hex")
      return {
        body,
        headers: { "content-type": "application/json", "x-razorpay-signature": signature },
      }
    },
    /** Does this while Razorpay makes its next order, before it answers. */
    meanwhile(act: () => Promise<void>) {
      meanwhile = act
    },
    /** A new shopper: no order, no payment, and nothing asked. */
    reset() {
      orders.length = 0
      payments = []
      refunds = []
      meanwhile = null
      asked.length = 0
    },
  }
}
