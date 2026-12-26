import { hourClosed, laterOf, limitsReached, onlineClosed, type LimitSource } from "../pay-limits"

// The arithmetic of the limits on one account (ADR 0195), over its payment attempts of the last day: when
// paying online is closed to it, until when, and when the operator is told.

const now = new Date("2026-12-23T12:00:00.000Z")
const ago = (hours: number) => new Date(now.getTime() - hours * 3_600_000)

/** A hold that started so many hours ago and that nobody paid for. */
const unpaid = (hours: number, overrides: Partial<LimitSource> = {}): LimitSource => ({
  status: "expired",
  end_reason: "lapsed",
  late: false,
  last_error: null,
  refund_taken_at: null,
  created_at: ago(hours),
  // A hold's deadline is ten minutes after its start.
  expires_at: new Date(ago(hours).getTime() + 10 * 60_000),
  ...overrides,
})

/** A payment that went back so many hours ago, since the bag had changed. */
const sentBack = (hours: number, overrides: Partial<LimitSource> = {}): LimitSource =>
  unpaid(hours, {
    status: "refunded",
    end_reason: null,
    last_error: "attempt_superseded",
    refund_taken_at: ago(hours),
    ...overrides,
  })

const six = [20, 16, 12, 8, 4, 1].map((hours) => unpaid(hours))
const three = [20, 9, 2].map((hours) => sentBack(hours))

describe("onlineClosed", () => {
  it("is open while fewer than six holds of the last day went unpaid", () => {
    expect(onlineClosed([], now)).toBeNull()
    expect(onlineClosed(six.slice(1), now)).toBeNull()
    expect(onlineClosed([...six.slice(1), unpaid(24)], now)).toBeNull()
  })

  it("closes at the sixth, until the first of the six is a day old", () => {
    const closed = { reason: "unpaid_limit", opens_at: new Date(ago(20).getTime() + 86_400_000) }
    expect(onlineClosed(six, now)).toEqual(closed)
    // With more than six, the sixth newest is the one that has to be a day old.
    expect(onlineClosed([unpaid(23), ...six], now)).toEqual(closed)
  })

  it("counts no hold that was paid for, given up or paid for late", () => {
    const five = six.slice(1)
    for (const status of ["settling", "converted", "refunded"] as const) {
      expect(onlineClosed([...five, unpaid(3, { status, end_reason: null })], now)).toBeNull()
    }
    // A late payment that is becoming its order, or became it, frees the hold.
    for (const status of ["active", "settling", "converted"] as const) {
      expect(onlineClosed([...five, unpaid(3, { status, late: true })], now)).toBeNull()
    }
    expect(onlineClosed([...five, unpaid(3, { end_reason: "abandoned" })], now)).toBeNull()
  })

  it("closes at the third payment that went back for a changed bag, until the first is a day old", () => {
    expect(onlineClosed(three.slice(1), now)).toBeNull()
    expect(onlineClosed(three, now)).toEqual({
      reason: "payments_back_limit",
      opens_at: new Date(ago(20).getTime() + 86_400_000),
    })
  })

  it("counts a payment from when it went back, or from its hold while Razorpay hasn't taken it", () => {
    const [, second, last] = three
    // Held for 30 hours ago, and sent back an hour ago, as when a bank answers late.
    const late = sentBack(30, { refund_taken_at: ago(1) })
    expect(onlineClosed([late, second!, last!], now)).toMatchObject({
      opens_at: new Date(ago(9).getTime() + 86_400_000),
    })
    const waiting = sentBack(3, { status: "refund_pending", refund_taken_at: null })
    expect(onlineClosed([waiting, second!, last!], now)).not.toBeNull()
    expect(onlineClosed([sentBack(24), second!, last!], now)).toBeNull()
  })

  it("never counts a payment that went back for the store's own sake", () => {
    for (const last_error of ["insufficient_inventory", "order_not_made", null]) {
      expect(onlineClosed([...three.slice(1), sentBack(5, { last_error })], now)).toBeNull()
    }
  })

  // ADR 0205.
  it("never counts a payment that a cash order took the place of, for the shopper or for the operator", () => {
    const attempts = three.map((one) => ({ ...one, last_error: "paid_in_cash_instead" }))
    expect(onlineClosed(attempts, now)).toBeNull()
    expect(limitsReached({ provider: "razorpay", cash_orders: 0, attempts }, now)).toEqual([])
  })

  it("keeps a hold among the six that ran out before its payment came, whatever that went back for", () => {
    const paidTooLate = (hours: number, overrides: Partial<LimitSource> = {}) =>
      unpaid(hours, {
        ...{ status: "refunded", end_reason: "lapsed", last_error: "temporarily_reserved" },
        refund_taken_at: ago(hours - 0.2),
        ...overrides,
      })
    const lost = [
      paidTooLate(20),
      paidTooLate(16, { last_error: "insufficient_inventory", status: "refund_failed" }),
      paidTooLate(12, { last_error: "order_not_made", status: "refund_pending" }),
    ]

    expect(onlineClosed([...lost, ...six.slice(3)], now)).toEqual({
      reason: "unpaid_limit",
      opens_at: new Date(ago(20).getTime() + 86_400_000),
    })
    // Never as a payment that went back, of which there are three at the most.
    const online = { provider: "razorpay", cash_orders: 0 } as const
    expect(onlineClosed(lost, now)).toBeNull()
    expect(limitsReached({ ...online, attempts: lost }, now)).toEqual([])
    expect(limitsReached({ ...online, attempts: [...lost, ...six.slice(4)] }, now)).toEqual([
      "unpaid_holds",
    ])
    // For a changed bag it is both.
    const changed = paidTooLate(20, { last_error: "attempt_superseded" })
    expect(onlineClosed([changed, ...six.slice(1)], now)).not.toBeNull()
    expect(onlineClosed([changed, ...three.slice(1)], now)).not.toBeNull()
    // The same payments, made while their holds ran.
    const inTime = lost.map((one) => ({ ...one, end_reason: null }))
    expect(onlineClosed([...inTime, ...six.slice(3)], now)).toBeNull()
  })

  it("counts such a hold from its own start, though its pieces were taken again as the payment came", () => {
    const retaken = unpaid(1, {
      ...{ status: "refunded", late: true, last_error: "order_not_made" },
      created_at: ago(20),
    })
    expect(onlineClosed([retaken, ...six.slice(1)], now)).toEqual({
      reason: "unpaid_limit",
      opens_at: new Date(ago(20).getTime() + 86_400_000),
    })
  })

  it("gives a day eight holds that make no order, and no more: six unpaid, beside two whose payment went back", () => {
    const back = three.slice(1)
    expect(onlineClosed([...six.slice(1), ...back], now)).toBeNull()
    expect(onlineClosed([...six, ...back], now)).toMatchObject({ reason: "unpaid_limit" })
    expect(onlineClosed([...six.slice(1), ...three], now)).toMatchObject({
      reason: "payments_back_limit",
    })
  })

  it("opens again only when both have room", () => {
    expect(onlineClosed([...six, sentBack(10), sentBack(9), sentBack(2)], now)).toEqual({
      reason: "payments_back_limit",
      opens_at: new Date(ago(10).getTime() + 86_400_000),
    })
  })
})

describe("limitsReached", () => {
  const online = { provider: "razorpay", cash_orders: 0 } as const

  it("names a limit with the press that fills it, and with each one past it", () => {
    expect(limitsReached({ ...online, attempts: six.slice(2) }, now)).toEqual([])
    expect(limitsReached({ ...online, attempts: six.slice(1) }, now)).toEqual(["unpaid_holds"])
    expect(limitsReached({ ...online, attempts: six }, now)).toEqual(["unpaid_holds"])
    expect(limitsReached({ ...online, attempts: three.slice(1) }, now)).toEqual(["payments_back"])
    expect(limitsReached({ ...online, attempts: three.slice(2) }, now)).toEqual([])
  })

  it("names the cash orders on a cash order alone, and the other two on a payment online alone", () => {
    const attempts = [...six, ...three]
    const reached = (cash_orders: number) =>
      limitsReached({ provider: "cod", cash_orders, attempts }, now)
    expect([1, 2, 3].map(reached)).toEqual([[], ["cash_orders"], ["cash_orders"]])
    expect(limitsReached({ provider: "razorpay", cash_orders: 3, attempts: [] }, now)).toEqual([])
  })
})

describe("hourClosed", () => {
  const minutes = (count: number) => unpaid(count / 60)

  it("closes at the third unpaid hold of an hour, until the first of the three is an hour old", () => {
    const opens_at = new Date(now.getTime() + 15 * 60_000)
    expect(hourClosed([minutes(45), minutes(20)], now)).toBeNull()
    expect(hourClosed([minutes(45), minutes(20), minutes(5)], now)).toEqual({
      ...{ reason: "holds_an_hour", opens_at },
    })
    expect(hourClosed([minutes(60), minutes(20), minutes(5)], now)).toBeNull()
  })

  it("stands beside a limit of the day, and the later of the two says", () => {
    const recent = [minutes(40), minutes(20), minutes(5)]
    const day = (attempts: LimitSource[]) =>
      laterOf([onlineClosed(attempts, now), hourClosed(attempts, now)])
    // The day's six open in ten minutes, the hour's three in twenty.
    const old = [unpaid(24 - 10 / 60), unpaid(23), unpaid(22)]
    expect(day([...old, ...recent])).toEqual({
      ...{ reason: "holds_an_hour", opens_at: new Date(now.getTime() + 20 * 60_000) },
    })
    expect(day([unpaid(20), unpaid(16), unpaid(12), ...recent])).toMatchObject({
      reason: "unpaid_limit",
    })
    expect(laterOf([null, null])).toBeNull()
  })
})
