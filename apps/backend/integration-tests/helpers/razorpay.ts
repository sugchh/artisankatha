import type { RazorpayPayment } from "../../src/modules/razorpay/client"

const API = "https://api.razorpay.com/v1"

type Order = { id: string; amount: number; currency: string; receipt: string }

/**
 * A Razorpay for the tests. It answers the store's requests in place of the network, and it
 * remembers each one. A request for any other address fails the test.
 */
export function standInRazorpay() {
  const orders: Order[] = []
  let payments: (RazorpayPayment & { email: string })[] = []
  let meanwhile: (() => Promise<void>) | null = null
  const asked: { call: string; body: Record<string, unknown> }[] = []

  function newOrder(body: Record<string, unknown>): Order {
    const { amount, receipt } = body
    const id = `order_Test${orders.length + 1}`
    orders.push({ id, amount: Number(amount), currency: "INR", receipt: String(receipt) })
    return orders[orders.length - 1]
  }

  function answer(call: string, body: Record<string, unknown>): object | null {
    if (call === "POST /orders") return newOrder(body)
    const [, what, id, detail] = call.split("/")
    if (what === "orders" && detail === "payments") return { items: payments }
    if (what === "orders") return orders.find((order) => order.id === id) ?? null
    if (detail === "refund") return { id: "rfnd_Test1", status: "processed" }
    const payment = payments.find((made) => made.id === id)
    return payment ? Object.assign(payment, { status: "captured" }) : null
  }

  globalThis.fetch = async (input, init) => {
    const url = String(input)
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
    /** The shopper pays in Razorpay's window: the order's whole amount, unless a test says less. */
    pay(details: Partial<RazorpayPayment> = {}) {
      const order = orders[orders.length - 1]
      const payment: RazorpayPayment & { email: string } = {
        id: "pay_Test1",
        order_id: order.id,
        amount: order.amount,
        currency: order.currency,
        status: "captured",
        email: "asha@example.com",
        ...details,
      }
      payments.push(payment)
      return payment
    },
    /** Does this while Razorpay makes its next order, before it answers. */
    meanwhile(act: () => Promise<void>) {
      meanwhile = act
    },
    /** A new shopper: no order, no payment, and nothing asked. */
    reset() {
      orders.length = 0
      payments = []
      meanwhile = null
      asked.length = 0
    },
  }
}
