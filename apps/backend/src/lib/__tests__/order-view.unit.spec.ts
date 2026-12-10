import { paymentMethodOf, paymentsOf } from "../order-view"

// What an order view says the buyer was charged and refunded (CONTEXT.md,
// "Refund"; ADR-331): the payments' own amounts, never Medusa's order
// total, which a refund lowers; each refund with the IST day it was
// started, the oldest first; and an order with no payment row, which no
// refund can touch, its own total.

describe("paymentsOf", () => {
  it("charges what the payments took and lists each refund by its IST day, the oldest first", () => {
    expect(
      paymentsOf({
        total: 1099,
        payment_collections: [
          {
            payments: [
              {
                amount: 1199,
                refunds: [
                  // 00:30 on 2 November in India, still 1 November in UTC.
                  { amount: 50, created_at: "2026-11-01T19:00:00.000Z" },
                  { amount: 100, created_at: "2026-10-31T06:00:00.000Z" },
                ],
              },
            ],
          },
        ],
      })
    ).toEqual({
      charged: 119_900,
      refunds: [
        { amount_paise: 10_000, started_on: "2026-10-31" },
        { amount_paise: 5_000, started_on: "2026-11-02" },
      ],
    })
  })

  it("charges an order with no payment its own total, so the sums never read it as all discount", () => {
    for (const payment_collections of [[], [{ payments: [] }], null]) {
      expect(paymentsOf({ total: 1199, payment_collections })).toEqual({
        charged: 119_900,
        refunds: [],
      })
    }
  })
})

// The store's own cases (ADR 0101): how an order was paid, by its payment's provider, a cash order
// placed before lesson 95 through Medusa's own system provider included (ADR 0008).
describe("paymentMethodOf", () => {
  const paidThrough = (provider_id: string) => ({
    id: "order_01",
    total: 849,
    payment_collections: [{ payments: [{ provider_id, amount: 849 }] }],
  })

  it("names the way to pay by the store's two providers, and Medusa's system provider as cash", () => {
    expect(paymentMethodOf(paidThrough("pp_razorpay_razorpay"))).toBe("razorpay")
    expect(paymentMethodOf(paidThrough("pp_cod_cod"))).toBe("cod")
    expect(paymentMethodOf(paidThrough("pp_system_default"))).toBe("cod")
  })

  it("refuses an order paid through no provider of the store's", () => {
    expect(() => paymentMethodOf(paidThrough("pp_stripe_stripe"))).toThrow(
      "Order order_01 was paid through no provider of the store's"
    )
  })
})
