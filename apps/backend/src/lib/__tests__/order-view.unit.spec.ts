import {
  lineFacts,
  paidForOrder,
  paymentMethodOf,
  paymentsOf,
  type MethodPayment,
} from "../order-view"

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

  // The store's own case (ADR 0170).
  it("lists no refund that Razorpay never answered for, since nobody knows that it went", () => {
    const refund = (status: string, amount: number) => ({
      ...{ status, amount, created_at: "2026-10-31T06:00:00.000Z" },
    })
    const refunds = [refund("pending", 300), refund("succeeded", 100)]
    expect(
      paymentsOf({ total: 1199, payment_collections: [{ payments: [{ amount: 1199, refunds }] }] })
    ).toEqual({
      charged: 119_900,
      refunds: [{ amount_paise: 10_000, started_on: "2026-10-31" }],
    })
  })

  // The store's own cases (ADR 0170): Medusa cancels the part that was marked as paid by a refund that
  // sends nobody anything, and one that the operator sent names its UTR.
  describe("with a part that the operator had marked as paid", () => {
    const at = "2026-12-23T06:00:00.000Z"
    const refund = (amount: number, note?: string) => ({
      ...{ amount, note, status: "succeeded", created_at: at },
    })
    const sums = (status: string, provider_id: string, ...byUpi: ReturnType<typeof refund>[]) =>
      paymentsOf({
        ...{ status, total: 3097 },
        payment_collections: [
          { payments: [{ provider_id, amount: 1598, refunds: [refund(1598)] }] },
          { payments: [{ provider_id: "pp_system_default", amount: 1499, refunds: byUpi }] },
        ],
      })
    const [online, day] = ["pp_razorpay_razorpay", "2026-12-23"]
    const razorpays = { amount_paise: 159_800, started_on: day }

    it("lists no refund of a cancelled order that nobody sent, and says what comes by UPI", () => {
      expect(sums("canceled", online, refund(1499))).toEqual({
        charged: 309_700,
        refunds: [razorpays],
        by_upi: 149_900,
      })
    })

    it("lists the one that went by UPI, as such, and what is left of the part", () => {
      const went = { amount_paise: 50_000, started_on: day, by_upi: true }
      const sent = refund(500, " AXIS123456789012 ")
      expect(sums("canceled", online, sent, refund(999))).toEqual({
        charged: 309_700,
        refunds: [razorpays, went],
        by_upi: 99_900,
      })
      const whole = refund(1499, "AXIS123456789012")
      expect(sums("canceled", online, whole).by_upi).toBe(0)
      // The order stands, so nothing is still to send.
      expect(sums("completed", online, sent)).toEqual({
        charged: 309_700,
        refunds: [razorpays, went],
      })
    })

    it("says so of a cash order that was marked as paid, and lists what went by UPI as any cash refund", () => {
      const cash = (...byUpi: ReturnType<typeof refund>[]) =>
        sums("canceled", "pp_cod_cod", ...byUpi)
      expect(cash(refund(1499))).toEqual({
        charged: 309_700,
        refunds: [razorpays],
        by_upi: 149_900,
      })
      expect(cash(refund(1499, "AXIS123456789012"))).toEqual({
        charged: 309_700,
        refunds: [razorpays, { amount_paise: 149_900, started_on: day }],
      })
    })
  })

  // The store's own cases (ADR 0168).
  describe("with a payment that was refunded before the order was made", () => {
    const madeAt = "2026-12-22T06:00:00.000Z"
    const refunded = (amount: number, created_at: string) => ({
      amount: 1598,
      refunds: [{ status: "succeeded", amount, created_at }],
    })
    const earlier = refunded(1598, "2026-12-22T05:59:59.000Z")
    const sums = (...payments: { amount: number; refunds: typeof earlier.refunds }[]) =>
      paymentsOf({ total: 1598, created_at: madeAt, payment_collections: [{ payments }] })

    it("charges what the payment that paid took, and lists no refund of the other", () => {
      expect(sums(earlier, { amount: 1598, refunds: [] })).toEqual({
        charged: 159_800,
        refunds: [],
      })
    })

    it("still lists the refunds of the payment that paid, in part or in full, beside the whole charge", () => {
      for (const [amount, amount_paise] of [
        [100, 10_000],
        [1598, 159_800],
      ] as const) {
        expect(sums(earlier, refunded(amount, "2026-12-23T06:00:00.000Z"))).toEqual({
          charged: 159_800,
          refunds: [{ amount_paise, started_on: "2026-12-23" }],
        })
      }
    })

    it("charges a half-made order that nothing paid for its own total, once, and lists no refund", () => {
      expect(sums(earlier, earlier)).toEqual({ charged: 159_800, refunds: [] })
    })
  })

  // The store's own cases (ADR 0168): when an order changes before its cash is recorded, Medusa cancels
  // the payment, which nobody captured, and asks for the whole of what is owed by then in a new one.
  describe("with a cash payment that Medusa cancelled for a new one", () => {
    const [booked, changed, later] = [
      "2026-12-22T06:00:00.000Z",
      "2026-12-23T06:00:00.000Z",
      "2026-12-24T06:00:00.000Z",
    ]
    const parcel = (created_at: string, canceled_at: string | null = null) => ({
      ...{ id: "ful_1", created_at, canceled_at },
    })
    const cancelled = (amount: number) => ({ amount, captured_at: null, canceled_at: changed })
    const captured = (amount: number, canceled_at: string | null = null) => ({
      ...{ amount, captured_at: later, canceled_at },
    })
    type Row = ReturnType<typeof cancelled> | ReturnType<typeof captured>
    /** What the order charged, each of its payments in a collection of its own, as Medusa leaves them. */
    const charged = (fulfillments: ReturnType<typeof parcel>[], ...payments: Row[]) =>
      paymentsOf({
        total: 1499,
        fulfillments,
        payment_collections: payments.map((payment) => ({ payments: [payment] })),
      }).charged

    it("charges the cash that the courier collected, once, when a piece came back before it was recorded and the rest was then marked as paid", () => {
      expect(charged([parcel(booked)], cancelled(2998), captured(1499))).toBe(299_800)
    })

    it("charges the new payment alone when it is the larger, as for a piece added after the parcel was booked", () => {
      expect(charged([parcel(booked)], cancelled(1598), captured(3097))).toBe(309_700)
    })

    it("charges the new payment alone when the order was edited before its parcel, since the courier asks for that", () => {
      for (const fulfillments of [[], [parcel(later)], [parcel(booked, changed), parcel(later)]]) {
        expect(charged(fulfillments, cancelled(4497), captured(2998))).toBe(299_800)
        expect(charged(fulfillments, cancelled(1598), captured(3097))).toBe(309_700)
      }
    })

    it("goes on showing the one payment of a cancelled order, or of a parcel that came back to origin", () => {
      // Medusa leaves a cancelled order's total as it was.
      const payment_collections = [{ payments: [cancelled(2998)] }]
      expect(paymentsOf({ total: 2998, payment_collections }).charged).toBe(299_800)
      expect(charged([parcel(booked)], cancelled(2998))).toBe(299_800)
    })

    // ADR 0171: Medusa has no payment for the new total until Create shipment opens one.
    it("charges an order edited before its parcel its own total, which the courier will ask for, however often it was edited", () => {
      for (const fulfillments of [[], [parcel(booked, changed)]]) {
        expect(charged(fulfillments, cancelled(2998))).toBe(149_900)
        expect(charged(fulfillments, cancelled(1598), cancelled(3097))).toBe(149_900)
      }
    })

    it("charges an order in cash its own total until its parcel, though an edit that was cut short left the payment of before standing", () => {
      const standing = { amount: 2998, captured_at: null, provider_id: "pp_cod_cod" }
      const asked = (fulfillments: ReturnType<typeof parcel>[], provider_id: string) =>
        paymentsOf({
          ...{ total: 1499, fulfillments },
          payment_collections: [{ payments: [{ ...standing, provider_id }] }],
        }).charged
      expect(asked([], "pp_cod_cod")).toBe(149_900)
      expect(asked([parcel(booked, changed)], "pp_cod_cod")).toBe(149_900)
      // The parcel's payment is what the courier collects, whatever an edit does after it. One online
      // goes by what it is for.
      expect(asked([parcel(booked)], "pp_cod_cod")).toBe(299_800)
      expect(asked([], "pp_razorpay_razorpay")).toBe(299_800)
    })

    it("adds the payment for what an edit added to one that was captured, cancelled since or not", () => {
      expect(charged([parcel(booked)], captured(1598), captured(1499))).toBe(309_700)
      expect(charged([parcel(booked)], captured(1598, later), captured(1499))).toBe(309_700)
    })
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
    expect(paidForOrder({ refunds: [refund(before)] }, { created_at: madeAt })).toBe(false)
    expect(paidForOrder({ refunds: [refund(before)] }, { created_at: new Date(madeAt) })).toBe(
      false
    )
    expect(
      paidForOrder({ refunds: [null, refund(after), refund(before)] }, { created_at: madeAt })
    ).toBe(false)
  })

  it("is yes for one refunded at the order's own time or later, or not at all", () => {
    for (const at of [madeAt, new Date(madeAt), after]) {
      expect(paidForOrder({ refunds: [refund(at)] }, { created_at: madeAt })).toBe(true)
    }
    for (const refunds of [[], [null], null, undefined]) {
      expect(paidForOrder({ refunds }, { created_at: madeAt })).toBe(true)
    }
  })

  it("is yes when a date is missing, or the refund never succeeded", () => {
    expect(paidForOrder({ refunds: [refund(null)] }, { created_at: madeAt })).toBe(true)
    for (const unknown of [null, undefined]) {
      expect(paidForOrder({ refunds: [refund(before)] }, { created_at: unknown })).toBe(true)
    }
    // A crash left it pending, and Razorpay may never have heard of it.
    expect(paidForOrder({ refunds: [refund(before, "pending")] }, { created_at: madeAt })).toBe(
      true
    )
  })

  // What became of its money says nothing: Razorpay refused the refund, and gives the payment back later.
  it("is no for a payment that another attempt than the order's own took, though nothing was refunded", () => {
    const order = { created_at: madeAt, metadata: { v: 1, attempt_id: "pa_2", promise: null } }
    const tookBy = (attempt_id: string) => ({ data: { attempt_id }, refunds: [] })
    expect(paidForOrder(tookBy("pa_1"), order)).toBe(false)
    expect(paidForOrder(tookBy("pa_2"), order)).toBe(true)
  })

  it("is yes when the payment or the order names no attempt, such as one that Admin marked as paid", () => {
    const own = { v: 1, attempt_id: "pa_2", promise: null }
    for (const data of [{}, null, undefined, "pa_1", { attempt_id: 1 }]) {
      expect(paidForOrder({ data }, { created_at: madeAt, metadata: own })).toBe(true)
    }
    for (const metadata of [{}, null, undefined, { attempt_id: "pa_2" }]) {
      const order = { created_at: madeAt, metadata }
      expect(paidForOrder({ data: { attempt_id: "pa_1" } }, order)).toBe(true)
    }
  })
})

// The store's own cases (ADR 0101): how an order was paid, by its payment's provider, a cash order
// placed before lesson 95 through Medusa's own system provider included (ADR 0008).
describe("paymentMethodOf", () => {
  const paidThrough = (provider_id: string) => ({
    id: "order_01",
    created_at: "2026-12-22T06:00:00.000Z",
    total: 849,
    metadata: null,
    payment_collections: [{ payments: [{ provider_id, data: {}, amount: 849, refunds: [] }] }],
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

  // ADR 0168: the bag's payment collection keeps the payments of a making that failed, and the order
  // made next takes them over.
  describe("with a payment left from an earlier making of the bag", () => {
    const [before, after] = ["2026-12-22T05:59:59.000Z", "2026-12-22T06:30:00.000Z"]
    const online = (refundedAt?: string): MethodPayment => ({
      provider_id: "pp_razorpay_razorpay",
      data: {},
      refunds: refundedAt ? [{ status: "succeeded", created_at: refundedAt }] : [],
    })
    const cash: MethodPayment = { provider_id: "pp_cod_cod", data: {}, refunds: [] }
    const paidBy = (...payments: MethodPayment[]) =>
      paymentMethodOf({
        id: "order_01",
        created_at: "2026-12-22T06:00:00.000Z",
        metadata: null,
        payment_collections: [{ payments }],
      })

    it("goes by the payment that paid for the order, not by one refunded before the order was made", () => {
      expect(paidBy(online(before), cash)).toBe("cod")
      expect(paidBy(online(before), online())).toBe("razorpay")
    })

    it("stays online for an order of which an edit added a part that Admin marked as paid", () => {
      const marked = { ...cash, provider_id: "pp_system_default" }
      expect(paidBy(online(), marked)).toBe("razorpay")
      expect(paidBy(marked, online(after))).toBe("razorpay")
      expect(paidBy(cash, marked)).toBe("cod")
    })

    it("stays online for an order whose own payment was refunded since", () => {
      expect(paidBy(online(before), online(after))).toBe("razorpay")
    })

    it("still names one for a half-made order that nothing paid for, so its page opens", () => {
      expect(paidBy(online(before))).toBe("razorpay")
    })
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
