import { RazorpayError } from "../../modules/razorpay/client"
import {
  differencesOf,
  readRazorpaySince,
  saidOf,
  type Held,
  type HeldRefund,
  type StoreRows,
} from "../compare-razorpay"

// The comparison of the store with Razorpay after its database went back to an earlier moment
// (ADR 0169): what Razorpay's two lists say, page by page and at its own pace, and each difference by
// the order it is about. What the operator reads names payments, orders and amounts, and nobody.

const refund = (id: string, amount: number, over: Partial<HeldRefund> = {}): HeldRefund => ({
  ...{ id, payment_id: "pay_1", amount, receipt: null, status: "processed", utr_or_arn: null },
  ...{ at: AT + 7_200, ...over },
})
/** A refund as the store's row has it, in rupees. */
const known = (id: string, amount: number, over: object = {}) => ({
  ...{ id, amount, status: "succeeded", created_at: "2026-12-23", updated_at: "2026-12-23" },
  ...over,
})
const AT = Date.parse("2026-12-23T05:30:00.000Z") / 1000
const pay = (over: Partial<Held> = {}): Held => ({
  payment_id: "pay_1",
  razorpay_order_id: "order_R1",
  status: "captured",
  amount: 159_800,
  given_back: 0,
  paid_at: AT,
  refunds: [],
  ...over,
})
const rows = (over: Partial<StoreRows> = {}): StoreRows => ({
  razorpay_order_id: "order_R1",
  attempt: { id: "pa_1", status: "converted", end_reason: null },
  order: {
    id: "order_1",
    display_id: 1005,
    cancelled: false,
    created_at: new Date((AT + 20) * 1000),
    payments: [{ payment_id: "pay_1", rows: [], recorded: [] }],
  },
  ...over,
})
const order = (over: Partial<NonNullable<StoreRows["order"]>>) => ({ ...rows().order!, ...over })
const kinds = (held: Held[], store: StoreRows[]) =>
  differencesOf(held, store).map(({ kind, order }) => [kind, order?.display_id ?? null])

describe("differencesOf", () => {
  /** The order with these refunds of its payment on it. */
  const withRefunds = (...refunds: ReturnType<typeof known>[]) =>
    rows({
      order: order({
        payments: [{ payment_id: "pay_1", rows: refunds, recorded: [] }],
      }),
    })

  it("is nothing when each payment made its order, and each refund is on it", () => {
    expect(kinds([pay()], [rows()])).toEqual([])
    const back = pay({
      given_back: 50_000,
      refunds: [refund("rfnd_1", 50_000, { receipt: "ref_1" })],
    })
    expect(kinds([back], [withRefunds(known("ref_1", 500))])).toEqual([])
  })

  it("names money that no attempt has, and not a payment that failed or whose money went back", () => {
    expect(kinds([pay()], [])).toEqual([["unknown", null]])
    expect(kinds([pay({ status: "authorized" })], [])).toEqual([["only_held", null]])
    expect(kinds([pay({ given_back: 159_800, status: "refunded" })], [])).toEqual([])
    expect(kinds([pay({ given_back: 59_800 })], [])).toEqual([["unknown", null]])
    for (const status of ["created", "failed"] as const) {
      expect(kinds([pay({ status })], [])).toEqual([])
    }
  })

  // Two refunds were added up, and the operator who pressed their sum sent it a second time.
  it("names each refund that the order lacks by itself, whether all of its money went back or a part", () => {
    const two = [refund("rfnd_1", 20_000), refund("rfnd_2", 30_000)]
    const part = pay({ given_back: 50_000, refunds: two })
    expect(differencesOf([part], [rows()])).toMatchObject([
      { kind: "refund", refund: { id: "rfnd_1", amount: 20_000 } },
      { kind: "refund", refund: { id: "rfnd_2", amount: 30_000 } },
    ])
    const whole = pay({
      ...{ given_back: 159_800, status: "refunded" },
      refunds: [refund("rfnd_1", 50_000, { receipt: "ref_1" }), refund("rfnd_2", 109_800)],
    })
    expect(differencesOf([whole], [withRefunds(known("ref_1", 500))])).toMatchObject([
      { kind: "gone_back", refund: { id: "rfnd_2", amount: 109_800 } },
    ])
  })

  // By sums, ₹300 made in the dashboard is less than the ₹500 that the order has and Razorpay failed.
  it("knows a refund by the rule that writes it down: one beside a failed one is lacking, one in its place isn't", () => {
    const failed = refund("rfnd_1", 50_000, { receipt: "ref_1", status: "failed" })
    const on = withRefunds(known("ref_1", 500))
    const beside = pay({ given_back: 30_000, refunds: [failed, refund("rfnd_2", 30_000)] })
    expect(differencesOf([beside], [on])).toMatchObject([
      { kind: "refund", refund: { id: "rfnd_2", amount: 30_000 } },
    ])
    const inPlace = pay({ given_back: 50_000, refunds: [failed, refund("rfnd_2", 50_000)] })
    expect(kinds([inPlace], [on])).toEqual([])
    // Everything went back there: the failed one is in it, and Refund finds the rest by its amount.
    const whole = { status: "refunded", given_back: 159_800 } as const
    const all = pay({ ...whole, refunds: [failed, refund("rfnd_2", 159_800)] })
    expect(differencesOf([all], [on])).toMatchObject([
      { kind: "gone_back", refund: { id: "rfnd_2", amount: 109_800 } },
    ])
  })

  it("leaves a cancelled order's refund and an attempt that is still open to the store's own job, and says so", () => {
    const cancelled = rows({ order: order({ cancelled: true }) })
    expect(kinds([pay()], [cancelled])).toEqual([["waits", 1005]])
    expect(kinds([pay({ given_back: 159_800, status: "refunded" })], [cancelled])).toEqual([])
    for (const status of ["active", "settling", "refund_pending"] as const) {
      const open = rows({ order: null, attempt: { id: "pa_1", status, end_reason: null } })
      expect(kinds([pay()], [open])).toEqual([["waits", null]])
    }
    const lapsed = { id: "pa_1", status: "expired", end_reason: "lapsed" } as const
    expect(kinds([pay()], [rows({ order: null, attempt: lapsed })])).toEqual([["waits", null]])
    const givenUp = { ...lapsed, end_reason: "abandoned" } as const
    expect(kinds([pay()], [rows({ order: null, attempt: givenUp })])).toEqual([["unknown", null]])
  })

  it("names an order that was made long after its payment, since it may have been made and sent before", () => {
    const made = (minutes: number) =>
      rows({ order: order({ created_at: new Date((AT + minutes * 60) * 1000) }) })
    expect(kinds([pay()], [made(4)])).toEqual([])
    expect(kinds([pay()], [made(300)])).toEqual([["made_again", 1005]])
    const part = { given_back: 50_000, refunds: [refund("rfnd_1", 50_000)] }
    expect(kinds([pay(part)], [made(300)])).toEqual([
      ["refund", 1005],
      ["made_again", 1005],
    ])
    const whole = { given_back: 159_800, refunds: [refund("rfnd_1", 159_800)] }
    expect(kinds([pay(whole)], [made(300)])).toEqual([["gone_back", 1005]])
    // The first try at paying failed, and the payment that made the order came long after it.
    const failed = pay({ payment_id: "pay_0", status: "failed", paid_at: AT - 3_600 })
    expect(kinds([failed, pay()], [made(4)])).toEqual([])
  })

  it("names a second payment beside the order's own", () => {
    const second = pay({ payment_id: "pay_2" })
    expect(differencesOf([pay(), second], [rows()])).toMatchObject([
      { kind: "second", held: { payment_id: "pay_2" }, order: { display_id: 1005 } },
    ])
  })
})

describe("readRazorpaySince", () => {
  const [from, to] = [new Date("2026-12-22T21:00:00.000Z"), new Date("2026-12-23T08:30:00.000Z")]
  const payment = (id: string, over: object = {}) => ({
    ...{ id, order_id: `order_${id}`, amount: 159_800, amount_refunded: 0, currency: "INR" },
    ...{ status: "captured" as const, method: "upi", created_at: AT, notes: {} },
    ...over,
  })
  const refund = (id: string, payment_id: string) => ({
    ...{ id, payment_id, amount: 50_000, status: "processed" as const, created_at: AT + 60 },
  })
  /** Razorpay's lists, a page at a time, which is too busy at first for as many reads as `busy`. */
  function razorpay(payments: object[], refunds: object[], one = payment("old"), busy = 0) {
    const asked: string[] = []
    const waits: number[] = []
    const page = (name: string, all: object[]) => async (span: Record<string, number>) => {
      asked.push(`${name} ${span.from} ${span.to} ${span.skip}`)
      if (busy-- > 0) throw new RazorpayError("unavailable", "Razorpay is unavailable")
      return all.slice(span.skip, span.skip! + 100)
    }
    const api = {
      paymentsMade: page("payments", payments),
      refundsMade: page("refunds", refunds),
      payment: async (id: string) => {
        asked.push(`payment ${id}`)
        return { ...one, id }
      },
      // The whole list of one payment, with what it gave back before the span.
      paymentRefunds: async (id: string) => {
        asked.push(`refunds of ${id}`)
        const own = refunds.filter((one) => (one as { payment_id: string }).payment_id === id)
        const all = [...own, { ...refund("rfnd_before", id), status: "failed" }]
        return all.map((one) => ({ receipt: null, utr_or_arn: null, ...one }))
      },
    }
    const wait = async (ms: number) => void waits.push(ms)
    return { read: () => readRazorpaySince(api as never, from, to, wait), asked, waits }
  }

  it("reads every page of both lists over one span of time, and a payment that is listed twice once", async () => {
    const payments = Array.from({ length: 230 }, (_, n) => payment(`pay_${n}`))
    const { read, asked } = razorpay([...payments, payments[0]!], [refund("rfnd_1", "pay_3")])
    const held = await read()
    expect(held).toHaveLength(230)
    // The rule needs each refund of the payment, those from before the moment too.
    expect(held[3]).toMatchObject({
      payment_id: "pay_3",
      refunds: [
        { id: "rfnd_1", at: AT + 60 },
        { id: "rfnd_before", status: "failed" },
      ],
    })
    const span = `${from.getTime() / 1000} ${to.getTime() / 1000}`
    expect(asked).toEqual([
      ...[0, 100, 200].map((skip) => `payments ${span} ${skip}`),
      `refunds ${span} 0`,
      "refunds of pay_3",
    ])
  })

  it("reads the payment of a refund by itself when it was paid before the moment", async () => {
    const old = payment("pay_old", { amount_refunded: 50_000, created_at: AT - 86_400 })
    const { read, asked } = razorpay(
      [],
      [refund("rfnd_1", "pay_old"), refund("rfnd_2", "pay_old")],
      old
    )
    expect(await read()).toMatchObject([
      { payment_id: "pay_old", given_back: 50_000, refunds: [{}, {}, {}] },
    ])
    expect(asked.filter((call) => call.startsWith("payment "))).toEqual(["payment pay_old"])
  })

  it("waits longer each time Razorpay is too busy, and gives up rather than compare a part", async () => {
    const busy = razorpay([payment("pay_1")], [], undefined, 2)
    expect(await busy.read()).toHaveLength(1)
    const [first, second] = busy.waits
    expect(second).toBeGreaterThan(first!)

    await expect(razorpay([payment("pay_1")], [], undefined, 99).read()).rejects.toThrow(
      /^Razorpay couldn't be read, so nothing was compared/
    )
  })
})

describe("saidOf", () => {
  it("names the payment, the amount, the day and what to do, and nothing about the shopper", () => {
    const payments = [{ payment_id: "pay_2", rows: [], recorded: [] }]
    const lines = saidOf(
      differencesOf(
        [
          pay(),
          pay({
            ...{ payment_id: "pay_2", razorpay_order_id: "order_R2", given_back: 50_000 },
            refunds: [refund("rfnd_1", 20_000), refund("rfnd_2", 30_000, { at: null })],
          }),
        ],
        [rows({ razorpay_order_id: "order_R2", order: order({ payments }) })]
      )
    )
    expect(lines).toEqual([
      expect.stringMatching(/^MONEY THE STORE DOESN'T KNOW/),
      "  pay_1: ₹1,598, paid 2026-12-23 11:00, Razorpay order order_R1",
      expect.stringMatching(/^REFUNDS THAT THE ORDER DOESN'T SHOW\. Press Refund once/),
      "  #1005: ₹200 went back, 2026-12-23 13:00, refund rfnd_1, of payment pay_2 (₹1,598)",
      "  #1005: ₹300 went back, refund rfnd_2, of payment pay_2 (₹1,598)",
    ])
  })

  it("says so when there is no difference", () => {
    expect(saidOf([])).toEqual(["The store and Razorpay agree."])
  })
})
