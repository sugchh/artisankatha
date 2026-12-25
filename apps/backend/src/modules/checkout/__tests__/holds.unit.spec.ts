import {
  holdAllowanceWait,
  holdLinesOf,
  isLiveHold,
  openPayment,
  sumHoldLines,
  type AllowanceSource,
  type HoldSource,
} from "../holds"

// The seam is the pure arithmetic over attempt rows: which rows hold, how
// many units each inventory item has in other shoppers' holds (03 §2.7), and
// how long the hold allowance makes a shopper wait (ADR-224).

const now = new Date("2026-10-03T09:30:00.000Z")
const ahead = new Date("2026-10-03T09:35:00.000Z")
const behind = new Date("2026-10-03T09:29:59.000Z")

function attempt(overrides: Partial<HoldSource>): HoldSource {
  return {
    cart_id: "cart_theirs",
    status: "active",
    expires_at: ahead,
    hold_lines: { lines: [{ inventory_item_id: "iitem_stole", quantity: 1 }] },
    ...overrides,
  }
}

describe("isLiveHold", () => {
  it("holds while active or settling with the deadline ahead, and never otherwise", () => {
    expect(isLiveHold(attempt({}), now)).toBe(true)
    expect(isLiveHold(attempt({ status: "settling" }), now)).toBe(true)
    expect(isLiveHold(attempt({ expires_at: ahead.toISOString() }), now)).toBe(true)
    expect(isLiveHold(attempt({ expires_at: behind }), now)).toBe(false)
    expect(isLiveHold(attempt({ expires_at: now }), now)).toBe(false)
    for (const status of [
      "converted",
      "expired",
      "refund_pending",
      "refunded",
      "refund_failed",
    ] as const) {
      expect(isLiveHold(attempt({ status }), now)).toBe(false)
    }
  })
})

describe("openPayment", () => {
  const online = { ...attempt({}), provider: "razorpay" } as const
  const later = { ...online, expires_at: new Date("2026-10-03T09:38:00.000Z") }

  it("is the payment online whose hold runs, the one that ends last of several", () => {
    expect(openPayment([], now)).toBeNull()
    expect(openPayment([online], now)).toBe(online)
    expect(openPayment([online, later, { ...online, expires_at: behind }], now)).toBe(later)
    expect(openPayment([{ ...later, status: "expired" }, online], now)).toBe(online)
  })

  it("is never a cash order that is being placed", () => {
    expect(openPayment([{ ...later, provider: "cod" }], now)).toBeNull()
  })
})

describe("sumHoldLines", () => {
  it("sums the live holds per inventory item and leaves the viewer's own cart out", () => {
    const held = sumHoldLines(
      [
        attempt({ cart_id: "cart_a" }),
        attempt({
          cart_id: "cart_b",
          status: "settling",
          hold_lines: {
            lines: [
              { inventory_item_id: "iitem_stole", quantity: 1 },
              { inventory_item_id: "iitem_basket", quantity: 2 },
            ],
          },
        }),
        attempt({ cart_id: "cart_lapsed", expires_at: behind }),
        attempt({ cart_id: "cart_converted", status: "converted" }),
        attempt({
          cart_id: "cart_mine",
          hold_lines: { lines: [{ inventory_item_id: "iitem_basket", quantity: 1 }] },
        }),
      ],
      { now, viewerCartId: "cart_mine" }
    )
    expect(held).toEqual({ iitem_stole: 2, iitem_basket: 2 })
  })

  it("counts every cart's hold for a viewer without a cart", () => {
    expect(sumHoldLines([attempt({ cart_id: "cart_a" })], { now })).toEqual({ iitem_stole: 1 })
    expect(sumHoldLines([attempt({ cart_id: "cart_a" })], { now, viewerCartId: null })).toEqual({
      iitem_stole: 1,
    })
  })
})

describe("holdLinesOf", () => {
  // The store's column keeps its lines under `lines`, and a row that holds anything else is refused
  // rather than read as holding less, which would overstate what is free (ADR 0137).
  it("reads the json column's lines, and refuses a row that holds anything that is not a line", () => {
    expect(holdLinesOf({ lines: [{ inventory_item_id: "iitem_a", quantity: 2 }] })).toEqual([
      { inventory_item_id: "iitem_a", quantity: 2 },
    ])
    expect(holdLinesOf({ lines: [] })).toEqual([])
    for (const malformed of [
      { lines: [null] },
      { lines: ["iitem_a"] },
      { lines: [{ inventory_item_id: "iitem_a" }] },
      { lines: [{ inventory_item_id: "iitem_a", quantity: 0 }] },
      { lines: [{ inventory_item_id: 7, quantity: 1 }] },
      null,
      [{ inventory_item_id: "iitem_a", quantity: 1 }],
      { inventory_item_id: "iitem_a", quantity: 1 },
    ]) {
      expect(() => holdLinesOf(malformed)).toThrow("hold lines that can't be read")
    }
  })
})

describe("holdAllowanceWait", () => {
  // A hold started ten minutes before its deadline: started at 08:40 is a
  // deadline of 08:50.
  const startedAt = (time: string, overrides: Partial<AllowanceSource> = {}): AllowanceSource => {
    const start = new Date(`2026-10-03T${time}:00.000Z`)
    return {
      status: "expired",
      end_reason: "lapsed",
      late: false,
      expires_at: new Date(start.getTime() + 10 * 60_000),
      ...overrides,
    }
  }

  it("has a hold free while fewer than three unpaid holds started in the last hour", () => {
    expect(holdAllowanceWait([], now)).toBe(0)
    expect(holdAllowanceWait([startedAt("09:00"), startedAt("09:15")], now)).toBe(0)
  })

  it("waits for the oldest of three unpaid holds to be an hour old", () => {
    const holds = [
      startedAt("08:40"),
      startedAt("09:00", { end_reason: "superseded" }),
      startedAt("09:25", { status: "active", end_reason: null }),
    ]
    // 08:40 plus an hour is 09:40, ten minutes after 09:30.
    expect(holdAllowanceWait(holds, now)).toBe(600)
  })

  it("waits for the third newest when more than three are counted", () => {
    const holds = [startedAt("08:45"), startedAt("09:20"), startedAt("09:00"), startedAt("09:10")]
    // The third newest started at 09:00: free again at 10:00.
    expect(holdAllowanceWait(holds, now)).toBe(1800)
  })

  it("counts no hold that started an hour ago or more", () => {
    expect(
      holdAllowanceWait([startedAt("08:30"), startedAt("09:00"), startedAt("09:15")], now)
    ).toBe(0)
  })

  it("never counts a paid attempt, or one given up before it was paid", () => {
    const two = [startedAt("09:00"), startedAt("09:15")]
    for (const status of [
      "settling",
      "converted",
      "refund_pending",
      "refunded",
      "refund_failed",
    ] as const) {
      expect(holdAllowanceWait([...two, startedAt("09:20", { status })], now)).toBe(0)
    }
    expect(holdAllowanceWait([...two, startedAt("09:20", { end_reason: "abandoned" })], now)).toBe(
      0
    )
    // A late payment holds its pieces again, active, before its order exists.
    expect(
      holdAllowanceWait(
        [...two, startedAt("09:20", { status: "active", end_reason: null, late: true })],
        now
      )
    ).toBe(0)
  })
})
