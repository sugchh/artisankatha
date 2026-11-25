import type { RazorpayPayment } from "../../src/modules/razorpay/client"

const API = "https://api.razorpay.com/v1"

/**
 * A Razorpay for the tests. It answers the store's requests in place of the network, and it
 * remembers each one. A request for any other address fails the test.
 */
export function standInRazorpay() {
  let order = { id: "", amount: 0, currency: "INR" }
  let payments: (RazorpayPayment & { email: string })[] = []
  const asked: { call: string; body: Record<string, unknown> }[] = []

  function answer(call: string, body: Record<string, unknown>): object | null {
    const made = /^POST \/payments\/(\w+)\/(capture|refund)$/.exec(call)
    if (call === "POST /orders") return (order = { ...order, id: "order_Test1", ...amountOf(body) })
    if (call === "GET /orders/order_Test1/payments") return { items: payments }
    if (made?.[2] === "refund") return { id: "rfnd_Test1", status: "processed" }
    const payment = payments.find(({ id }) => id === made?.[1])
    return payment ? Object.assign(payment, { status: "captured" }) : null
  }

  const amountOf = (body: Record<string, unknown>) => ({ amount: Number(body.amount) })

  globalThis.fetch = async (input, init) => {
    const url = String(input)
    if (!url.startsWith(API)) throw new Error(`The tests don't expect a request to ${url}`)
    const call = `${init?.method} ${url.slice(API.length)}`
    const body = init?.body ? JSON.parse(String(init.body)) : {}
    asked.push({ call, body })
    const found = answer(call, body)
    return Response.json(found ?? { error: { code: "BAD_REQUEST_ERROR" } }, {
      status: found ? 200 : 400,
    })
  }

  return {
    asked,
    /** The shopper pays in Razorpay's window: the order's whole amount, unless a test says less. */
    pay(details: Partial<RazorpayPayment> = {}) {
      const payment: RazorpayPayment & { email: string } = {
        id: "pay_Test1",
        order_id: order.id,
        amount: order.amount,
        currency: "INR",
        status: "captured",
        email: "asha@example.com",
        ...details,
      }
      payments.push(payment)
      return payment
    },
    /** A new shopper: no order, no payment, and nothing asked. */
    reset() {
      order = { id: "", amount: 0, currency: "INR" }
      payments = []
      asked.length = 0
    },
  }
}
