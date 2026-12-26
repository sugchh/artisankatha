import {
  attemptEnding,
  lastLook,
  lastLookMadeBetween,
  reconcileAction,
  refundsFailingAfter,
  type ReconcileSource,
} from "../reconcile"

// The seam is the pure rule over one attempt row and the clock (04 D.4
// `reconcile-payment-attempts`; 03 §3.7): which run visits an attempt (two
// tiers on `last_reconciled_at`), what the visit does (settle, re-read or
// re-drive a refund, or only close it), and how a visit ends an attempt the
// settle left without a payment (lapsed at its deadline, abandoned after 24
// hours with no payment at all, or after 72 hours).

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const now = new Date("2026-10-03T12:00:00.000Z")
const ago = (ms: number) => new Date(now.getTime() - ms)

function attempt(overrides: Partial<ReconcileSource> = {}): ReconcileSource {
  return {
    status: "active",
    end_reason: null,
    provider: "razorpay",
    created_at: ago(5 * MINUTE),
    expires_at: new Date(now.getTime() + 5 * MINUTE),
    last_reconciled_at: null,
    refund_id: null,
    refund_failing_since: null,
    ...overrides,
  }
}

describe("reconcileAction", () => {
  it("leaves an attempt younger than two minutes to the shopper's own confirm", () => {
    expect(reconcileAction(attempt({ created_at: ago(119_000) }), now)).toBeNull()
    expect(reconcileAction(attempt({ created_at: ago(2 * MINUTE) }), now)).toBe("settle")
  })

  it("settles an active, settling or expired attempt on every run of its first thirty minutes", () => {
    const recently = { last_reconciled_at: ago(2 * MINUTE) }
    expect(reconcileAction(attempt(recently), now)).toBe("settle")
    expect(reconcileAction(attempt({ ...recently, status: "settling" }), now)).toBe("settle")
    expect(
      reconcileAction(
        attempt({ ...recently, status: "expired", end_reason: "superseded", expires_at: ago(1) }),
        now
      )
    ).toBe("settle")
    expect(
      reconcileAction(attempt({ ...recently, created_at: ago(29 * MINUTE + 59_000) }), now)
    ).toBe("settle")
  })

  it("visits an older attempt once an hour, counted from its last visit", () => {
    const old = { created_at: ago(3 * HOUR), status: "expired", end_reason: "lapsed" } as const
    expect(reconcileAction(attempt({ ...old, expires_at: ago(2 * HOUR) }), now)).toBe("settle")
    expect(
      reconcileAction(
        attempt({ ...old, expires_at: ago(2 * HOUR), last_reconciled_at: ago(59 * MINUTE) }),
        now
      )
    ).toBeNull()
    expect(
      reconcileAction(
        attempt({ ...old, expires_at: ago(2 * HOUR), last_reconciled_at: ago(HOUR) }),
        now
      )
    ).toBe("settle")
  })

  it("only closes an expired attempt whose settle window of 72 hours has passed", () => {
    const stale = attempt({
      status: "expired",
      end_reason: "lapsed",
      created_at: ago(73 * HOUR),
      expires_at: ago(72 * HOUR + 1),
    })
    expect(reconcileAction(stale, now)).toBe("close")
    // An active or settling attempt that far behind is the operator's, from
    // the Sentry errors its 72 hours raised.
    expect(reconcileAction({ ...stale, status: "settling", end_reason: null }, now)).toBeNull()
  })

  it("never visits an abandoned, converted or refunded attempt again", () => {
    expect(reconcileAction(attempt({ status: "expired", end_reason: "abandoned" }), now)).toBeNull()
    for (const status of ["converted", "refunded"] as const) {
      expect(reconcileAction(attempt({ status }), now)).toBeNull()
    }
  })

  it("re-reads a pending refund Razorpay has answered, and re-drives one it never got, on the same tiers", () => {
    const pending = { status: "refund_pending", refund_id: "rfnd_1" } as const
    expect(reconcileAction(attempt(pending), now)).toBe("refresh_refund")
    expect(reconcileAction(attempt({ ...pending, refund_id: null }), now)).toBe("redrive_refund")
    // A refund at normal speed takes 5 to 7 working days: it is re-read
    // hourly past the 72 hours, until Razorpay says processed or failed.
    const days = { ...pending, created_at: ago(9 * 24 * HOUR), expires_at: ago(9 * 24 * HOUR) }
    expect(reconcileAction(attempt({ ...days, last_reconciled_at: ago(HOUR) }), now)).toBe(
      "refresh_refund"
    )
    expect(
      reconcileAction(attempt({ ...days, last_reconciled_at: ago(10 * MINUTE) }), now)
    ).toBeNull()
  })
})

// The store's own cases (ADR 0200).
describe("a refund that failed", () => {
  /** One that first failed this long ago, and that the job last came to so long ago, if it did. */
  const failing = (since: number, visited: number | null = null) =>
    attempt({
      status: "refund_failed",
      created_at: ago(since + 3 * 24 * HOUR),
      expires_at: ago(since + 3 * 24 * HOUR),
      refund_failing_since: ago(since),
      last_reconciled_at: visited === null ? null : ago(visited),
    })
  const DAY = 24 * HOUR

  it("is tried once an hour for three days from when it first failed, however old the payment is", () => {
    expect(reconcileAction(failing(HOUR - 1), now)).toBeNull()
    expect(reconcileAction(failing(HOUR), now)).toBe("retry_refund")
    // The visit that met the refusal is written after it, and one before it counts for nothing.
    expect(reconcileAction(failing(HOUR, HOUR - 1), now)).toBeNull()
    expect(reconcileAction(failing(HOUR - 1, 2 * HOUR), now)).toBeNull()
    expect(reconcileAction(failing(3 * DAY - 1, HOUR), now)).toBe("retry_refund")
    expect(reconcileAction(failing(3 * DAY - 1, HOUR - 1), now)).toBeNull()
  })

  it("is tried once a day after them, and no more once 30 days are over", () => {
    expect(reconcileAction(failing(3 * DAY, HOUR), now)).toBeNull()
    expect(reconcileAction(failing(3 * DAY, DAY - 1), now)).toBeNull()
    expect(reconcileAction(failing(3 * DAY, DAY), now)).toBe("retry_refund")
    expect(reconcileAction(failing(30 * DAY, DAY), now)).toBe("retry_refund")
    expect(reconcileAction(failing(30 * DAY + 1, DAY), now)).toBeNull()
  })

  it("is tried at once when nobody wrote down since when, as for one from before the store did", () => {
    const old = { ...failing(60 * DAY, 60 * DAY), refund_failing_since: null }
    expect(reconcileAction(old, now)).toBe("retry_refund")
  })

  it("is asked for by when it first failed", () => {
    expect(refundsFailingAfter(now)).toEqual(ago(30 * DAY))
  })
})

describe("attemptEnding", () => {
  it("lapses an active attempt whose deadline passed with no payment, and only then", () => {
    expect(attemptEnding(attempt({ expires_at: ago(1) }), now, true)).toEqual({
      status: "expired",
      end_reason: "lapsed",
    })
    expect(attemptEnding(attempt({ expires_at: now }), now, true)).toEqual({
      status: "expired",
      end_reason: "lapsed",
    })
    expect(attemptEnding(attempt(), now, true)).toBeNull()
    expect(attemptEnding(attempt({ status: "settling", expires_at: ago(1) }), now, true)).toBeNull()
  })

  it("abandons an expired attempt 24 hours on when its Razorpay order has no payment at all", () => {
    const lapsed = attempt({ status: "expired", end_reason: "lapsed" })
    expect(attemptEnding({ ...lapsed, expires_at: ago(24 * HOUR + 1) }, now, false)).toEqual({
      status: "expired",
      end_reason: "abandoned",
    })
    expect(attemptEnding({ ...lapsed, expires_at: ago(24 * HOUR + 1) }, now, true)).toBeNull()
    expect(attemptEnding({ ...lapsed, expires_at: ago(23 * HOUR) }, now, false)).toBeNull()
    // Razorpay could not be asked: nothing is decided on a guess.
    expect(attemptEnding({ ...lapsed, expires_at: ago(25 * HOUR) }, now, "unavailable")).toBeNull()
  })

  it("abandons any expired attempt once its 72 hours have passed, whatever Razorpay holds", () => {
    const superseded = attempt({
      status: "expired",
      end_reason: "superseded",
      expires_at: ago(72 * HOUR + 1),
    })
    for (const paid of [true, false, "unavailable"] as const) {
      expect(attemptEnding(superseded, now, paid)).toEqual({
        status: "expired",
        end_reason: "abandoned",
      })
    }
    expect(attemptEnding({ ...superseded, end_reason: "abandoned" }, now, false)).toBeNull()
  })

  it("gives up a cash-on-delivery attempt still holding, whose placement stopped before its order existed", () => {
    // No money moved (04 D.5, COD placement): the reconciler never places
    // an order the shopper did not see go through.
    for (const status of ["active", "settling"] as const) {
      expect(attemptEnding(attempt({ provider: "cod", status }), now, false)).toEqual({
        status: "expired",
        end_reason: "abandoned",
      })
    }
  })

  it("leaves every other status as it is", () => {
    for (const status of ["converted", "refund_pending", "refunded", "refund_failed"] as const) {
      expect(attemptEnding(attempt({ status, expires_at: ago(80 * HOUR) }), now, false)).toBeNull()
    }
  })
})

// The store's own cases (ADR 0190): the last look once an attempt's 72 hours are over. An attempt
// that `reconcileAction` leaves alone is never left for good.
describe("the last look", () => {
  /** An attempt whose window closed this long ago, visited last while it was open. */
  const closed = (since: number, overrides: Partial<ReconcileSource> = {}) =>
    attempt({
      created_at: ago(72 * HOUR + 10 * MINUTE + since),
      expires_at: ago(72 * HOUR + since),
      last_reconciled_at: ago(HOUR + since),
      ...overrides,
    })

  it("closes an attempt that is still active or settling, however long ago its window closed, once an hour until it ends", () => {
    for (const status of ["active", "settling"] as const) {
      expect(lastLook(closed(1, { status }), now)).toBe("close")
      expect(lastLook(closed(30 * 24 * HOUR, { status }), now)).toBe("close")
      expect(lastLook(closed(HOUR, { status, last_reconciled_at: null }), now)).toBe("close")
      const visited = { status, last_reconciled_at: ago(59 * MINUTE) }
      expect(lastLook(closed(2 * HOUR, visited), now)).toBeNull()
      expect(lastLook(closed(-1, { status }), now)).toBeNull()
      expect(attemptEnding(closed(1, { status }), now)).toEqual({
        status: "expired",
        end_reason: "abandoned",
      })
    }
    expect(lastLook(closed(1, { provider: "cod" }), now)).toBe("close")
  })

  it("looks once at an attempt that became an order, or was given up, in the week after its window closed", () => {
    for (const ended of [
      { status: "converted" },
      { status: "expired", end_reason: "abandoned" },
    ] as const) {
      expect(lastLook(closed(1, ended), now)).toBe("look")
      expect(lastLook(closed(HOUR, { ...ended, last_reconciled_at: null }), now)).toBe("look")
      expect(lastLook(closed(7 * 24 * HOUR, ended), now)).toBe("look")
      expect(lastLook(closed(7 * 24 * HOUR + 1, ended), now)).toBeNull()
      expect(lastLook(closed(HOUR, { ...ended, last_reconciled_at: ago(1) }), now)).toBeNull()
      expect(lastLook(closed(-1, ended), now)).toBeNull()
      expect(lastLook(closed(1, { ...ended, provider: "cod" }), now)).toBeNull()
    }
  })

  // A second payment of the order can have come after the first went back, and nobody else would find it.
  it("looks once at one whose payment went back, or still goes back, in the same week", () => {
    for (const status of ["refund_pending", "refunded", "refund_failed"] as const) {
      expect(lastLook(closed(1, { status }), now)).toBe("look")
      expect(lastLook(closed(7 * 24 * HOUR, { status }), now)).toBe("look")
      expect(lastLook(closed(7 * 24 * HOUR + 1, { status }), now)).toBeNull()
      expect(lastLook(closed(HOUR, { status, last_reconciled_at: ago(1) }), now)).toBeNull()
      expect(lastLook(closed(-1, { status }), now)).toBeNull()
    }
  })

  it("leaves an expired one to its own closing", () => {
    expect(lastLook(closed(1, { status: "expired", end_reason: "lapsed" }), now)).toBeNull()
  })

  it("comes 72 hours after the first deadline, though a late payment moves the deadline at each visit", () => {
    const late = {
      ...({ status: "settling", late: true, last_reconciled_at: ago(HOUR) } as const),
      expires_at: ago(50 * MINUTE),
    }
    const over = attempt({ ...late, created_at: ago(72 * HOUR + 10 * MINUTE + 1) })
    expect(reconcileAction(over, now)).toBeNull()
    expect(lastLook(over, now)).toBe("close")
    const under = attempt({ ...late, created_at: ago(72 * HOUR + 10 * MINUTE) })
    expect(reconcileAction(under, now)).toBe("settle")
    expect(lastLook(under, now)).toBeNull()
  })

  it("asks for every attempt that may be due it by when it was made", () => {
    const { after, before } = lastLookMadeBetween(now)
    const madeOf = (since: number) => new Date(closed(since).created_at)
    for (const since of [1, 7 * 24 * HOUR]) {
      expect(madeOf(since).getTime()).toBeGreaterThan(after.getTime())
      expect(madeOf(since).getTime()).toBeLessThan(before.getTime())
    }
  })
})
