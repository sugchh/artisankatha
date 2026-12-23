import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { hearPaidOrders } from "../razorpay-webhook"

// The store's own answer to a delivery that Razorpay signed (ADR 0169): which ones it hears, what it
// keeps of them, and which it doesn't pass on to Medusa. What comes of one, on the booted backend, is
// integration-tests/http/paid-attempts.spec.ts's.

const ORDER = { id: "order_01", amount_paid: 159800, notes: { attempt_id: "pa_01" } }
const PAYMENT = {
  ...{ id: "pay_01", order_id: "order_01", amount: 159800, notes: [] },
  ...{ email: "asha@example.com", contact: "+919812345678", vpa: "asha@okaxis" },
}

/** What the store does with a delivery: the events it emits, and whether Medusa gets the delivery. */
async function heard(body: unknown) {
  const events: unknown[] = []
  const answered: number[] = []
  let passedOn = false
  const emit = async (event: unknown, options: unknown) => void events.push([event, options])
  await hearPaidOrders(
    { body, scope: { resolve: () => ({ emit }) } } as unknown as MedusaRequest,
    { sendStatus: (status: number) => answered.push(status) } as unknown as MedusaResponse,
    () => (passedOn = true)
  )
  return { events, answered, passedOn }
}

const delivery = (event: string, payload: object) => ({ event, payload })
const OWN = [
  { name: "ak.payment_attempt.razorpay_paid", data: { razorpay_order_id: "order_01" } },
  { delay: 2_000 },
]

describe("a delivery from Razorpay, as the store hears it", () => {
  it("is heard and passed on to Medusa once the money was taken, with nothing of the payer kept", async () => {
    for (const body of [
      delivery("order.paid", { order: { entity: ORDER }, payment: { entity: PAYMENT } }),
      delivery("payment.captured", { payment: { entity: PAYMENT } }),
    ]) {
      expect(await heard(body)).toEqual({ events: [OWN], answered: [], passedOn: true })
    }
  })

  it("is the store's alone while the payment is only authorized, since Medusa would make the order with it as it stands", async () => {
    const body = delivery("payment.authorized", { payment: { entity: PAYMENT } })
    expect(await heard(body)).toEqual({ events: [OWN], answered: [200], passedOn: false })
  })

  it("is passed on and no more when it says of no payment that was made, or can't be read", async () => {
    for (const body of [
      delivery("payment.failed", { payment: { entity: PAYMENT } }),
      delivery("refund.processed", { payment: { entity: PAYMENT } }),
      delivery("payment.captured", { payment: { entity: { ...PAYMENT, order_id: null } } }),
      { event: "order.paid" },
      undefined,
    ]) {
      expect(await heard(body)).toEqual({ events: [], answered: [], passedOn: true })
    }
  })
})
