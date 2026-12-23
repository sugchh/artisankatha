import { createHmac } from "node:crypto"

import type { RazorpayPayment } from "../../src/modules/razorpay/client"
import { fakesOrigin } from "./fakes"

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
  receipt: string | null
  notes: Record<string, string>
  speed_requested: string
  status: "pending" | "processed" | "failed"
  acquirer_data: { arn: string | null }
}
/**
 * What Razorpay does with the refunds of an order's payments: takes each `pending` and has
 * processed it, with the bank's ARN, by the next read (`processed`, the default) or failed it
 * (`failed`), refuses every one (`refused`), or takes each and loses the answer (`lost`).
 */
export type RefundMode = "processed" | "failed" | "refused" | "lost"
/**
 * What Razorpay does with the next capture of an order's payment: refuses it, takes it and loses the
 * answer (`lost`), or never hears of it (`unheard`).
 */
export type CaptureFault = "refused" | "lost" | "unheard"
type Answer = Readonly<{ status: number; json: object }>

/** What a webhook delivery is: its bytes as Razorpay signed them, and its headers. */
export type Delivery = Readonly<{ body: string; headers: Record<string, string> }>

/**
 * A Razorpay for the tests. It answers the store's requests in place of the network, and it
 * remembers each one. A test can have it fail or refuse an order's refunds, or go down for an
 * order's payments, as the old store's fake did (ADR 0138). A request for any other address fails
 * the test, but for one to the fakes service, such as the security check's, a Google sign-in's or
 * Shiprocket's, which goes on to the fake Cloudflare, Google or Shiprocket there.
 */
export function standInRazorpay() {
  const orders: Order[] = []
  let payments: Payment[] = []
  let refunds: Refund[] = []
  let meanwhile: (() => Promise<void>) | null = null
  const asked: { call: string; body: Record<string, unknown> }[] = []
  const refundModes = new Map<string, RefundMode>()
  const outages = new Map<string, { after: number }>()
  const captureFaults = new Map<string, CaptureFault>()

  function newOrder({ amount, receipt, notes }: Record<string, unknown>): Order {
    const id = `order_Test${orders.length + 1}`
    const order = { id, amount: Number(amount), currency: "INR", receipt: String(receipt) }
    orders.push({ ...order, status: "created", notes: notes as Record<string, string> })
    return orders[orders.length - 1]
  }

  function newRefund(payment_id: string, body: Record<string, unknown>): Refund {
    refunds.push({
      id: `rfnd_Test${refunds.length + 1}`,
      payment_id,
      amount: Number(body.amount),
      receipt: typeof body.receipt === "string" ? body.receipt : null,
      notes: (body.notes ?? {}) as Record<string, string>,
      speed_requested: typeof body.speed === "string" ? body.speed : "normal",
      status: "pending",
      acquirer_data: { arn: null },
    })
    return refunds[refunds.length - 1]
  }

  const orderOf = (paymentId: string) => payments.find(({ id }) => id === paymentId)?.order_id ?? ""

  // Razorpay processes a refund after answering it pending, or fails it in the order's `failed`
  // mode, by the time anyone reads it again.
  function settled(refund: Refund): Refund {
    if (refund.status !== "pending") return refund
    if (refundModes.get(orderOf(refund.payment_id)) === "failed") {
      refund.status = "failed"
      // The money is the store's again.
      const payment = payments.find(({ id }) => id === refund.payment_id)
      if (payment?.status === "refunded") payment.status = "captured"
    } else {
      refund.status = "processed"
      refund.acquirer_data = { arn: `${Date.now()}`.padStart(14, "7") }
    }
    return refund
  }

  /**
   * Captures a payment that is only authorized. Razorpay refuses a second capture, and one of a
   * payment that failed or went back (seen on the real one in test mode, 23 December 2026).
   */
  function capture(payment: Payment): Answer {
    const orderId = payment.order_id ?? ""
    const fault = captureFaults.get(orderId)
    captureFaults.delete(orderId)
    if (fault === "refused") return refused("Your account can't capture this payment")
    if (fault === "unheard") return unavailable
    if (payment.status === "captured") return refused("This payment has already been captured")
    if (payment.status !== "authorized") {
      return refused(
        "Only payments which have been authorized and not yet captured can be captured"
      )
    }
    payment.status = "captured"
    return fault === "lost" ? unavailable : ok(payment)
  }

  /**
   * Refunds a payment that is captured. One whose whole amount went back reads `refunded`, and one
   * that is only authorized can't be refunded (seen on the real one, the same day).
   */
  function refund(payment: Payment, body: Record<string, unknown>): Answer {
    if (refundModes.get(payment.order_id ?? "") === "refused") {
      return refused("Refund could not be processed. Please try again later")
    }
    if (payment.status === "refunded") {
      return refused("The payment has been fully refunded already")
    }
    if (payment.status !== "captured") {
      return refused("The payment status should be captured for action to be taken")
    }
    const made = newRefund(payment.id, body)
    const back = refunds
      .filter(({ payment_id, status }) => payment_id === payment.id && status !== "failed")
      .reduce((sum, { amount }) => sum + amount, 0)
    if (back >= payment.amount) payment.status = "refunded"
    return refundModes.get(payment.order_id ?? "") === "lost" ? unavailable : ok(made)
  }

  // Whether a read of the order's payments, or of their refunds, meets Razorpay down: answered as
  // usual while the outage's `after` lasts, then refused with 503 until the order is back up.
  function down(orderId: string): boolean {
    const outage = outages.get(orderId)
    if (!outage) return false
    if (outage.after === 0) return true
    outage.after -= 1
    return false
  }

  const ok = (json: object): Answer => ({ status: 200, json })
  const refused = (description?: string): Answer => ({
    status: 400,
    json: { error: { code: "BAD_REQUEST_ERROR", ...(description && { description }) } },
  })
  const unavailable: Answer = { status: 503, json: { error: { code: "SERVER_ERROR" } } }

  function answer(call: string, body: Record<string, unknown>): Answer {
    if (call === "POST /orders") return ok(newOrder(body))
    const [method, what, id, detail] = call.split(/ \/|\//)
    if (what === "orders" && detail === "payments") {
      return down(id) ? unavailable : ok({ items: payments })
    }
    if (what === "orders") {
      const order = orders.find((made) => made.id === id)
      return order ? ok(order) : refused()
    }
    const payment = payments.find((made) => made.id === id)
    if (!payment) return refused()
    if (detail === "refunds") {
      if (down(payment.order_id ?? "")) return unavailable
      return ok({ items: refunds.filter((made) => made.payment_id === id).map(settled) })
    }
    if (detail === "refund") return refund(payment, body)
    if (method === "POST" && detail === "capture") return capture(payment)
    return ok(payment)
  }

  // A call to the fakes service that the HTTP tests start goes on to it: the security check's to the
  // fake Cloudflare (ADR 0135), a Google sign-in's to the fake Google, where helpers/google.ts sends
  // them (ADR 0134), and Shiprocket's to the fake Shiprocket (ADR 0141).
  const passOn = globalThis.fetch
  const fakes = `${fakesOrigin().origin}/`
  globalThis.fetch = async (input, init) => {
    const url = String(input)
    if (url.startsWith(fakes)) return passOn(input, init)
    if (!url.startsWith(API)) throw new Error(`The tests don't expect a request to ${url}`)
    const call = `${init?.method} ${url.slice(API.length)}`
    const body = init?.body ? JSON.parse(String(init.body)) : {}
    asked.push({ call, body })
    if (call === "POST /orders" && meanwhile) {
      const race = meanwhile
      meanwhile = null
      await race()
    }
    const { status, json } = answer(call, body)
    return Response.json(json, { status })
  }

  return {
    asked,
    /**
     * The shopper pays in Razorpay's window: the last order, or the one `order_id` names, its whole
     * amount unless a test says less. The payment carries its order's notes, as a real one does when
     * the checkout sends none (seen in test mode, 23 December 2026).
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
        notes: order.notes,
        email: "asha@example.com",
        ...details,
      }
      payments.push(payment)
      return payment
    },
    /**
     * The delivery Razorpay sends about the last order: an event, its payload, and the signature of
     * those bytes with the webhook's secret. `order.paid` carries the order and its payment, and a
     * payment's own events carry the payment alone. It is about the order's last payment, or the one
     * a test names.
     */
    deliver(
      event: string,
      secret = String(process.env.RAZORPAY_WEBHOOK_SECRET),
      about?: Payment
    ): Delivery {
      const order = orders[orders.length - 1]
      const payment = about ?? payments.filter(({ order_id }) => order_id === order.id).at(-1)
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
    /** What Razorpay does with the refunds of the order's payments from now on. */
    refundMode(orderId: string, mode: RefundMode) {
      refundModes.set(orderId, mode)
    },
    /**
     * Razorpay down for the order's payments and their refunds once `after` more of those reads
     * have been answered, or back up. A read the store asks again after a failure counts too.
     */
    outage(orderId: string, reads: "down" | "up", after = 0) {
      if (reads === "down") outages.set(orderId, { after })
      else outages.delete(orderId)
    },
    /** What Razorpay does with the next capture of the order's payment. */
    captureFault(orderId: string, fault: CaptureFault) {
      captureFaults.set(orderId, fault)
    },
    /** The refunds of the order's payments, as Razorpay holds them now. */
    refundsOf(orderId: string): readonly Refund[] {
      return refunds.filter((refund) => orderOf(refund.payment_id) === orderId)
    },
    /** A new shopper: no order, no payment, and nothing asked. */
    reset() {
      orders.length = 0
      payments = []
      refunds = []
      meanwhile = null
      asked.length = 0
      refundModes.clear()
      outages.clear()
      captureFaults.clear()
    },
  }
}
