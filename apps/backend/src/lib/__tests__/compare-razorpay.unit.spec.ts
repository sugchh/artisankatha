import { RazorpayError } from "../../modules/razorpay/client"
import {
  differencesOf,
  readRazorpaySince,
  saidOf,
  type Held,
  type StoreRows,
} from "../compare-razorpay"

// The comparison of the store with Razorpay after its database went back to an earlier moment
// (ADR 0169): what Razorpay's two lists say, page by page and at its own pace, and each difference by
// the order it is about. What the operator reads names payments, orders and amounts, and nobody.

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
    payments: [{ payment_id: "pay_1", known_back: 0 }],
  },
  ...over,
})
const order = (over: Partial<NonNullable<StoreRows["order"]>>) => ({ ...rows().order!, ...over })
const kinds = (held: Held[], store: StoreRows[]) =>
  differencesOf(held, store).map(({ kind, order }) => [kind, order?.display_id ?? null])

describe("differencesOf", () => {
  it("is nothing when each payment made its order, and each refund is on it", () => {
    expect(kinds([pay()], [rows()])).toEqual([])
    const back = order({ payments: [{ payment_id: "pay_1", known_back: 50_000 }] })
    expect(kinds([pay({ given_back: 50_000 })], [rows({ order: back })])).toEqual([])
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

  it("tells an order whose whole money went back from one of which a part did, and an amount that the order has already", () => {
    const back = (given_back: number) =>
      pay({ given_back, status: given_back === 159_800 ? "refunded" : "captured" })
    expect(differencesOf([back(159_800)], [rows()])).toMatchObject([
      { kind: "gone_back", missing: 159_800 },
    ])
    expect(differencesOf([back(50_000)], [rows()])).toMatchObject([
      { kind: "refund", missing: 50_000 },
    ])
    const known = order({ payments: [{ payment_id: "pay_1", known_back: 50_000 }] })
    expect(differencesOf([back(159_800)], [rows({ order: known })])).toMatchObject([
      { kind: "gone_back", missing: 109_800 },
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
    expect(kinds([pay({ given_back: 50_000 })], [made(300)])).toEqual([
      ["refund", 1005],
      ["made_again", 1005],
    ])
    expect(kinds([pay({ given_back: 159_800 })], [made(300)])).toEqual([["gone_back", 1005]])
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
    }
    const wait = async (ms: number) => void waits.push(ms)
    return { read: () => readRazorpaySince(api as never, from, to, wait), asked, waits }
  }

  it("reads every page of both lists over one span of time, and a payment that is listed twice once", async () => {
    const payments = Array.from({ length: 230 }, (_, n) => payment(`pay_${n}`))
    const { read, asked } = razorpay([...payments, payments[0]!], [refund("rfnd_1", "pay_3")])
    const held = await read()
    expect(held).toHaveLength(230)
    expect(held[3]).toMatchObject({ payment_id: "pay_3", refunds: [{ refund_id: "rfnd_1" }] })
    const span = `${from.getTime() / 1000} ${to.getTime() / 1000}`
    expect(asked).toEqual([
      ...[0, 100, 200].map((skip) => `payments ${span} ${skip}`),
      `refunds ${span} 0`,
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
      { payment_id: "pay_old", given_back: 50_000, refunds: [{}, {}] },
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
    const lines = saidOf(
      differencesOf(
        [
          pay(),
          pay({
            ...{ payment_id: "pay_2", razorpay_order_id: "order_R2", given_back: 159_800 },
            ...{ status: "refunded", refunds: [{ refund_id: "rfnd_1", at: AT + 7_200 }] },
          }),
        ],
        [
          rows({
            razorpay_order_id: "order_R2",
            order: order({ payments: [{ payment_id: "pay_2", known_back: 0 }] }),
          }),
        ]
      )
    )
    expect(lines).toEqual([
      expect.stringMatching(/^MONEY THE STORE DOESN'T KNOW/),
      "  pay_1: ₹1,598, paid 2026-12-23 11:00, Razorpay order order_R1",
      expect.stringMatching(/^ORDERS WHOSE MONEY WENT BACK/),
      "  #1005: ₹1,598 of ₹1,598 went back, 2026-12-23 13:00 (rfnd_1), payment pay_2",
    ])
  })

  it("says so when there is no difference", () => {
    expect(saidOf([])).toEqual(["The store and Razorpay agree."])
  })
})
