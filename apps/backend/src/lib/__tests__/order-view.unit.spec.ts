import { lineFacts, paidForOrder, paymentMethodOf, paymentsOf } from "../order-view"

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

// The store's own cases (ADR 0168): a payment that was refunded before the order was made is left from
// an earlier making of the same bag, and never paid for the order.
describe("paidForOrder", () => {
  const madeAt = "2026-12-22T06:00:00.000Z"
  const [before, after] = ["2026-12-22T05:59:59.999Z", new Date("2026-12-22T06:00:00.001Z")]
  const refund = (created_at: string | Date | null, status = "succeeded") => ({
    status,
    created_at,
  })

  it("is no for a payment with a refund made before the order was, whatever came after", () => {
    expect(paidForOrder({ refunds: [refund(before)] }, madeAt)).toBe(false)
    expect(paidForOrder({ refunds: [refund(before)] }, new Date(madeAt))).toBe(false)
    expect(paidForOrder({ refunds: [null, refund(after), refund(before)] }, madeAt)).toBe(false)
  })

  it("is yes for one refunded at the order's own time or later, or not at all", () => {
    for (const at of [madeAt, new Date(madeAt), after]) {
      expect(paidForOrder({ refunds: [refund(at)] }, madeAt)).toBe(true)
    }
    for (const refunds of [[], [null], null, undefined]) {
      expect(paidForOrder({ refunds }, madeAt)).toBe(true)
    }
  })

  it("is yes when a date is missing, or the refund never succeeded", () => {
    expect(paidForOrder({ refunds: [refund(null)] }, madeAt)).toBe(true)
    for (const unknown of [null, undefined]) {
      expect(paidForOrder({ refunds: [refund(before)] }, unknown)).toBe(true)
    }
    // A crash left it pending, and Razorpay may never have heard of it.
    expect(paidForOrder({ refunds: [refund(before, "pending")] }, madeAt)).toBe(true)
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

// The store's own cases (ADR 0145): what a line says beside its title, from its piece's facts and
// its variant as they stand.
describe("lineFacts", () => {
  const variant = (value: string) => ({ options: [{ value, option: { title: "Blouse piece" } }] })

  it("names the option of a piece of two variants as the bag does, and what is included, a sentence each", () => {
    expect(
      lineFacts({
        product: {
          variants: [{ id: "variant_01" }, { id: "variant_02" }],
          product_details: {
            whats_included: { items: [{ quantity: 1, item: "saree" }], excludes: ["blouse piece"] },
            is_assorted: true,
            assorted_note: "Each one's border differs",
            stock_nature: "one_of_a_kind",
            returnable: true,
          },
        },
        variant: variant("Included"),
      })
    ).toEqual({
      option: "Blouse piece: Included",
      included: ["One saree. Blouse piece not included.", "Each one's border differs."],
      made_to_order: false,
      returnable: true,
    })
  })

  it("never lets a made-to-order piece come back, and keeps a piece the operator marked not returnable", () => {
    const facts = (details: { stock_nature: string; returnable: boolean }) =>
      lineFacts({ product: { variants: [{ id: "variant_01" }], product_details: details } })

    expect(facts({ stock_nature: "made_to_order", returnable: true })).toMatchObject({
      option: null,
      made_to_order: true,
      returnable: false,
    })
    expect(facts({ stock_nature: "small_batch", returnable: false })).toMatchObject({
      made_to_order: false,
      returnable: false,
    })
  })

  it("says none of them for a piece whose facts are gone, which may come back", () => {
    expect(lineFacts({ product: null, variant: null })).toEqual({
      option: null,
      included: [],
      made_to_order: false,
      returnable: true,
    })
  })
})
