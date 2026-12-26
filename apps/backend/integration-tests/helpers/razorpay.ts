import { now } from "../../src/lib/clock"
import { createHmac } from "node:crypto"
import { setTimeout as sleep } from "node:timers/promises"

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
  /** When it was asked for, in seconds. */
  created_at: number
}
/**
 * What Razorpay does with the refunds of an order's payments: takes each `pending` and has
 * processed it, with the bank's ARN, by the next read (`processed`, the default) or failed it
 * (`failed`), goes on working on it (`working`), or refuses every one (`refused`). It can also leave the
 * store without its answer: it makes the refund and the answer is lost (`unheard`), and its list doesn't have
 * it either for as long as that lasts (`unlisted`), or it is away and makes none (`away`).
 */
export type RefundMode =
  "processed" | "failed" | "working" | "refused" | "unheard" | "unlisted" | "away"
/**
 * What Razorpay does with the next capture of an order's payment: refuses it, takes it and its answer
 * is lost (`unheard`), or is away and takes nothing (`away`).
 */
export type CaptureFault = "refused" | "unheard" | "away"
/** An answer, or `lost`: Razorpay did what it was asked, and the store never hears so. */
type Answer = Readonly<{ status: number; json: object; lost?: true }>

/** What a webhook delivery is: its bytes as Razorpay signed them, and its headers. */
export type Delivery = Readonly<{ body: string; headers: Record<string, string> }>

/** Razorpay's own words for a refund that the store's account has no money for. */
const LOW_BALANCE =
  "Your account does not have enough balance to carry out the refund operation. You can add funds to your account from your Razorpay dashboard or capture new payments."

/**
 * A Razorpay for the tests. It answers the store's requests in place of the network, and it
 * remembers each one. A test can have it fail or refuse an order's refunds, or go down for an
 * order's payments, as the old store's fake did (ADR 0138). A request for any other address fails
 * the test, but for one to the fakes service, such as the security check's, a Google sign-in's or
 * Shiprocket's, which goes on to the fake Cloudflare, Google or Shiprocket there.
 *
 * What it does with a refund is what the real one did in test mode on 23 December 2026 (ADR 0191):
 * it takes a receipt once, whatever the amount, never gives back more than it took, says no in the
 * words here, and lists the newest refund first, 100 at most. While it makes one it takes no other of the
 * same payment (24 December 2026). Two things of a refund that its bank fails are
 * guesses, since test mode never fails one: it gives its amount back, as Razorpay's documents say,
 * and its receipt stays taken, the harder of the two ways.
 */
export function standInRazorpay() {
  const orders: Order[] = []
  let payments: Payment[] = []
  let refunds: Refund[] = []
  let meanwhile: (() => Promise<void>) | null = null
  const asked: { call: string; body: Record<string, unknown> }[] = []
  const refundModes = new Map<string, RefundMode>()
  const outages = new Map<string, { after: number }>()
  const slowReads = new Map<string, number>()
  const captureFaults = new Map<string, CaptureFault>()
  const making = new Set<string>()
  const unlisted = new Set<string>()
  let busyFor = { end: "", times: 0 }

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
      receipt: String(body.receipt ?? "") || null,
      notes: (body.notes ?? {}) as Record<string, string>,
      speed_requested: typeof body.speed === "string" ? body.speed : "normal",
      status: "pending",
      acquirer_data: { arn: null },
      created_at: Math.floor(now().getTime() / 1000),
    })
    const payment = payments.find(({ id }) => id === payment_id)
    if (payment) asItStands(payment)
    return refunds[refunds.length - 1]
  }

  /** What Razorpay still holds of a payment: a refund that its bank failed gave its amount back. */
  const leftOf = (payment: Payment) =>
    refunds
      .filter((one) => one.payment_id === payment.id && one.status !== "failed")
      .reduce((sum, { amount }) => sum - amount, payment.amount)

  /** A payment as Razorpay has it now: one whose whole amount went back is `refunded`. */
  function asItStands(payment: Payment): Payment {
    if (payment.status === "captured" || payment.status === "refunded") {
      payment.status = leftOf(payment) === 0 ? "refunded" : "captured"
    }
    return payment
  }

  const orderOf = (paymentId: string) => payments.find(({ id }) => id === paymentId)?.order_id ?? ""

  // Razorpay processes a refund after answering it pending, or fails it in the order's `failed`
  // mode, by the time anyone reads it again. In its `working` mode it stays pending.
  function settled(refund: Refund): Refund {
    const mode = refundModes.get(orderOf(refund.payment_id))
    if (refund.status !== "pending" || mode === "working") return refund
    if (mode === "failed") {
      refund.status = "failed"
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
    if (fault === "away") return unavailable
    if (payment.status === "captured") return refused("This payment has already been captured")
    if (payment.status !== "authorized") {
      return refused(
        "Only payments which have been authorized and not yet captured can be captured"
      )
    }
    payment.status = "captured"
    return fault === "unheard" ? { ...ok(payment), lost: true } : ok(payment)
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

  /** Makes a refund, or refuses it as Razorpay does, in its order of saying no and in its words. */
  function refund(payment: Payment, body: Record<string, unknown>): Answer {
    const mode = refundModes.get(payment.order_id ?? "")
    if (mode === "away") return unavailable
    if (mode === "refused") return refused(LOW_BALANCE)
    if (payment.status === "refunded") {
      return refused("The payment has been fully refunded already")
    }
    if (payment.status !== "captured") {
      return refused("The payment status should be captured for action to be taken")
    }
    const used = refunds.some(
      ({ payment_id, receipt }) => payment_id === payment.id && receipt === body.receipt
    )
    if (body.receipt && used) {
      return refused("Duplicate receipt found for this refund request.")
    }
    if (Number(body.amount) > leftOf(payment)) {
      // Alone it is more than was captured, or it is so beside what went back already.
      return refused(
        Number(body.amount) > payment.amount
          ? "The refund amount provided is greater than amount captured"
          : "The total refund amount is greater than the refund payment amount"
      )
    }
    const refund = newRefund(payment.id, body)
    if (mode === "unlisted") unlisted.add(refund.id)
    return mode === "unheard" || mode === "unlisted" ? { ...ok(refund), lost: true } : ok(refund)
  }

  /** A payment as Razorpay answers it, with what went back of it. */
  const asListed = (payment: Payment) => ({
    ...payment,
    amount_refunded: payment.amount - leftOf(payment),
  })

  /** A page of one of the account's two lists, as Razorpay gives it: 100 at most, between two times. */
  function listed(what: string): Answer {
    const [list, query] = what.split("?")
    const asked = Object.fromEntries(new URLSearchParams(query))
    if (Number(asked.count) > 100) return refused("The count may not be greater than 100.")
    const all = list === "payments" ? payments.map(asItStands).map(asListed) : refunds.map(settled)
    const items = all.filter(
      ({ created_at }) => created_at >= Number(asked.from) && created_at <= Number(asked.to)
    )
    const skip = Number(asked.skip)
    return ok({ items: items.reverse().slice(skip, skip + Number(asked.count)) })
  }

  function answer(call: string, body: Record<string, unknown>): Answer {
    if (call === "POST /orders") return ok(newOrder(body))
    if (/^GET \/(payments|refunds)\?/.test(call)) return listed(call.slice("GET /".length))
    const [asked, count] = call.split("?count=")
    const [method, what, id, detail] = asked!.split(/ \/|\//)
    if (what === "orders" && detail === "payments") {
      return down(id) ? unavailable : ok({ items: payments.map(asItStands) })
    }
    if (what === "orders") {
      const order = orders.find((made) => made.id === id)
      return order ? ok(order) : refused()
    }
    const made = payments.find((one) => one.id === id)
    if (!made) return refused()
    const payment = asItStands(made)
    if (detail === "refunds") {
      if (down(payment.order_id ?? "")) return unavailable
      const hides = refundModes.get(payment.order_id ?? "") === "unlisted"
      const items = refunds
        .filter((made) => made.payment_id === id && !(hides && unlisted.has(made.id)))
        .map(settled)
      // What the list has shown once, it goes on showing.
      for (const shown of items) unlisted.delete(shown.id)
      return ok({ items: [...items].reverse().slice(0, Number(count ?? 100)) })
    }
    if (detail === "refund") return refund(payment, body)
    if (method === "POST" && detail === "capture") return capture(payment)
    return ok(asListed(payment))
  }

  /** Two refunds of one payment that meet in the same moment: one is made, and the other is refused. */
  async function refundInTurn(call: string, body: Record<string, unknown>): Promise<Answer> {
    if (making.has(call)) return refused("invalid request sent")
    making.add(call)
    try {
      await sleep(5)
      return answer(call, body)
    } finally {
      making.delete(call)
    }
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
    if (busyFor.times > 0 && call.endsWith(busyFor.end)) {
      busyFor.times -= 1
      const error = { code: "BAD_REQUEST_ERROR", description: "Too many requests" }
      return Response.json({ error }, { status: 429, headers: { "retry-after": "2" } })
    }
    const body = init?.body ? JSON.parse(String(init.body)) : {}
    asked.push({ call, body })
    if (call === "POST /orders" && meanwhile) {
      const race = meanwhile
      meanwhile = null
      await race()
    }
    const slow = slowReads.get(/^GET \/orders\/([^/]+)\/payments$/.exec(call)?.[1] ?? "")
    if (slow) await sleep(slow)
    const { status, json, lost } = call.endsWith("/refund")
      ? await refundInTurn(call, body)
      : answer(call, body)
    if (lost) throw new Error("The operation was aborted due to timeout")
    return Response.json(json, { status })
  }

  return {
    asked,
    /** This second as a payment's `created_at`, for one that the store hears of later. */
    now: () => ({ created_at: Math.floor(now().getTime() / 1000) }),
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
        // As Razorpay has it: the second it was made, by the store's clock, and none twice.
        created_at: Math.max(
          Math.floor(now().getTime() / 1000),
          (payments.at(-1)?.created_at ?? 0) + 1
        ),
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
    /** Razorpay takes this long, in ms, for each read of the order's payments from now on. */
    slow(orderId: string, ms: number) {
      slowReads.set(orderId, ms)
    },
    /**
     * Razorpay turns away the next `times` calls whose path has this end, as the real one does with
     * some just after a full fifth minute: 429, with the 2 or 3 seconds to wait, and nothing done.
     */
    busy(end: "/refund" | "/refunds", times: number) {
      busyFor = { end, times }
    },
    /** What Razorpay does with the next capture of the order's payment. */
    captureFault(orderId: string, fault: CaptureFault) {
      captureFaults.set(orderId, fault)
    },
    /**
     * A refund that Razorpay holds and nothing of the store's asked for just now: one the operator
     * made in its dashboard, which has no receipt, or one whose request landed late.
     */
    made(paymentId: string, amount: number, receipt?: string) {
      return newRefund(paymentId, { amount, receipt })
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
      slowReads.clear()
      captureFaults.clear()
      unlisted.clear()
      busyFor.times = 0
    },
  }
}
