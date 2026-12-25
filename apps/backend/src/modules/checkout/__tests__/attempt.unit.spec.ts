import type { ErrorCode } from "@artisankatha/shared"

import {
  ORDER_NOT_MADE,
  attemptAnswer,
  deadlineAfterTry,
  ranOutUnpaid,
  refundReasonOf,
  settleOutcome,
  settleWindowEnd,
  type CompletionResult,
  type PaymentAttemptRow,
  type ReacquireResult,
  type SettlePlan,
} from "../attempt"
import type { AttemptCart } from "../cart"

// The store's own cases (ADR 0137): what settle makes of an attempt, decided once from its plan,
// a late payment's re-take and the completion, and written once.

const AT = new Date("2026-10-05T04:40:00.000Z")
const CART = { id: "cart_01" } as AttemptCart

/** A paid attempt's plan to complete its cart, on time or late. */
const plan = (provider: "razorpay" | "cod", late = false): SettlePlan => ({
  outcome: "complete",
  attempt_id: "pa_01",
  provider,
  cart: CART,
  late,
  payment_id: provider === "razorpay" ? "pay_01" : null,
})

const failed = (message: string, code: ErrorCode | null = null): CompletionResult => ({
  ok: false,
  unhonoured: false,
  message,
  code,
})

describe("settle's outcome", () => {
  it("leaves an attempt as it stands while nothing is paid, or once it settled", () => {
    for (const outcome of ["stored", "unpaid"] as const) {
      expect(
        settleOutcome(
          { outcome, attempt_id: "pa_01", provider: "razorpay" },
          undefined,
          undefined,
          AT
        )
      ).toEqual({ columns: null, refusal: null, refund: false })
    }
  })

  it("converts an attempt to the order its cart became, whoever made it", () => {
    const own: SettlePlan = {
      outcome: "order_exists",
      attempt_id: "pa_01",
      provider: "razorpay",
      order_id: "order_01",
    }
    const completed: CompletionResult = { ok: true, order_id: "order_02" }

    expect(settleOutcome(own, undefined, undefined, AT)).toEqual({
      columns: { id: "pa_01", status: "converted", order_id: "order_01", settled_at: AT },
      refusal: null,
      refund: false,
    })
    expect(settleOutcome(plan("cod"), undefined, completed, AT)).toEqual({
      columns: { id: "pa_01", status: "converted", order_id: "order_02", settled_at: AT },
      refusal: null,
      refund: false,
    })
  })

  it("refunds a payment it can't honour, and gives a cash attempt up, with the reason as the refusal", () => {
    const superseded: SettlePlan = {
      outcome: "unhonoured",
      attempt_id: "pa_01",
      provider: "razorpay",
      reason: "attempt_superseded",
      payment_id: "pay_01",
    }
    const taken: ReacquireResult = { ok: false, reason: "temporarily_reserved" }
    const refusedByHook: CompletionResult = { ok: false, unhonoured: true, code: "attempt_expired" }

    // The refund's obligation is written before any money moves, with its one receipt.
    expect(settleOutcome(superseded, undefined, undefined, AT)).toEqual({
      columns: {
        id: "pa_01",
        status: "refund_pending",
        last_error: "attempt_superseded",
        razorpay_payment_id: "pay_01",
        refund_receipt: "late_pa_01",
      },
      refusal: "attempt_superseded",
      refund: true,
    })
    expect(settleOutcome(plan("razorpay", true), taken, undefined, AT)).toMatchObject({
      columns: { status: "refund_pending", last_error: "temporarily_reserved" },
      refusal: "temporarily_reserved",
      refund: true,
    })
    expect(settleOutcome(plan("cod", true), taken, undefined, AT)).toEqual({
      columns: {
        id: "pa_01",
        status: "expired",
        end_reason: "abandoned",
        last_error: "temporarily_reserved",
      },
      refusal: "temporarily_reserved",
      refund: false,
    })
    expect(settleOutcome(plan("razorpay"), undefined, refusedByHook, AT)).toMatchObject({
      columns: { status: "refund_pending", last_error: "attempt_expired" },
      refusal: "attempt_expired",
      refund: true,
    })
  })

  // ADR 0195: such a hold stays one of the day's six.
  it("keeps that the hold ran out before the payment came, with every way that one goes back", () => {
    const refund = { refund_id: "rfnd_01", status: "pending", utr_or_arn: null } as const
    const taken: ReacquireResult = { ok: false, reason: "temporarily_reserved" }
    const gone: CompletionResult = { ok: false, unhonoured: true, code: "insufficient_inventory" }
    const undone = {
      ...failed("Connection terminated unexpectedly"),
      given_back: refund,
    } as CompletionResult
    const base = { attempt_id: "pa_01", provider: "razorpay", payment_id: "pay_01" } as const
    const outcomes = (lapsed: boolean) => {
      const late = { ...plan("razorpay", true), lapsed } as SettlePlan
      const reason = "attempt_superseded" as const
      return [
        settleOutcome({ ...base, outcome: "unhonoured", reason, lapsed }, undefined, undefined, AT),
        settleOutcome(
          { ...base, outcome: "given_back", reason, refund, lapsed },
          ...([undefined, undefined, AT] as const)
        ),
        settleOutcome(late, taken, undefined, AT),
        settleOutcome(late, { ok: true, promise: null }, gone, AT),
        settleOutcome(late, { ok: true, promise: null }, undone, AT),
      ].map(({ columns }) => [columns?.status, columns?.end_reason])
    }

    for (const row of outcomes(true)) expect(row).toEqual(["refund_pending", "lapsed"])
    for (const row of outcomes(false)) expect(row).toEqual(["refund_pending", undefined])
  })

  it("records any other failure of a payment online and leaves it settling, and gives a cash attempt up with its code", () => {
    expect(
      settleOutcome(plan("razorpay"), undefined, failed("Razorpay is unavailable"), AT)
    ).toEqual({
      columns: { id: "pa_01", last_error: "Razorpay is unavailable" },
      refusal: null,
      refund: false,
    })
    expect(settleOutcome(plan("cod"), undefined, failed("Paused", "ordering_paused"), AT)).toEqual({
      columns: { id: "pa_01", status: "expired", end_reason: "abandoned", last_error: "Paused" },
      refusal: "ordering_paused",
      refund: false,
    })
    expect(settleOutcome(plan("cod"), undefined, failed("No session"), AT)).toMatchObject({
      columns: { status: "expired", end_reason: "abandoned", last_error: "No session" },
      refusal: null,
      refund: false,
    })
  })
})

// ADR 0210: a hold isn't kept for a payment that no order came of.
describe("the deadline after a try that made no order", () => {
  const made = new Date("2026-10-05T04:00:00.000Z")
  const at = (time: string) => new Date(`2026-10-05T${time}.000Z`)
  const after = (stood: string, tried: string) =>
    deadlineAfterTry({ created_at: made, expires_at: at(stood) }, at(tried))

  it("is two minutes after the try, and two minutes past the first deadline at the most", () => {
    expect(after("04:10:00", "04:05:00")).toEqual(at("04:10:00"))
    expect(after("04:10:00", "04:09:00")).toEqual(at("04:11:00"))
    expect(after("04:11:00", "04:10:30")).toEqual(at("04:12:00"))
    expect(after("04:12:00", "04:11:59")).toEqual(at("04:12:00"))
  })

  it("is over already once the try came later than that", () => {
    expect(after("04:12:00", "04:12:01")).toEqual(at("04:12:00"))
    expect(after("04:10:00", "09:00:00")).toEqual(at("04:12:00"))
  })

  it("stays where a visit of the job's left it", () => {
    expect(after("05:10:00", "05:03:00")).toEqual(at("05:10:00"))
  })

  it("is written with the failure, and with an order whose money isn't taken", () => {
    const deadline_after = at("04:12:00")
    const late = { ...plan("razorpay", true), deadline_after } as SettlePlan
    const held: ReacquireResult = { ok: true, promise: null }
    const made: CompletionResult = { ok: true, order_id: "order_01" }
    const refused = { ok: false, message: "Razorpay refused the request (capture)" } as const
    const kept = { expires_at: deadline_after }
    expect(settleOutcome(late, held, failed("Razorpay is away"), AT).columns).toMatchObject(kept)
    expect(settleOutcome(late, held, made, AT, refused).columns).toMatchObject(kept)
    expect(settleOutcome(late, held, made, AT).columns).not.toHaveProperty("expires_at")
  })
})

// ADR 0190: the money of an attempt, wherever it went.
describe("settle's outcome for money that moved without it", () => {
  const refund = { refund_id: "rfnd_01", status: "pending", utr_or_arn: null } as const
  const TAKEN_BACK = {
    columns: {
      id: "pa_01",
      status: "refund_pending",
      last_error: ORDER_NOT_MADE,
      razorpay_payment_id: "pay_01",
      refund_receipt: "late_pa_01",
      refund_id: "rfnd_01",
      refund_status: "pending",
      utr_or_arn: null,
      refund_taken_at: AT,
    },
    refusal: null,
    // Nothing is refunded again.
    refund: false,
  }

  it("takes the refund that another hand made for the attempt's own, whether settle's making failed or it finds it later", () => {
    const failure = { ...failed("Connection terminated unexpectedly"), given_back: refund }
    expect(settleOutcome(plan("razorpay"), undefined, failure, AT)).toEqual(TAKEN_BACK)
    const found: SettlePlan = {
      outcome: "given_back",
      attempt_id: "pa_01",
      provider: "razorpay",
      reason: ORDER_NOT_MADE,
      payment_id: "pay_01",
      refund,
    }
    expect(settleOutcome(found, undefined, undefined, AT)).toEqual(TAKEN_BACK)
  })

  it("refunds a payment that made no order in time, and answers no refusal, since no shared code names it", () => {
    const late: SettlePlan = {
      outcome: "unhonoured",
      attempt_id: "pa_01",
      provider: "razorpay",
      reason: ORDER_NOT_MADE,
      payment_id: "pay_01",
    }
    expect(settleOutcome(late, undefined, undefined, AT)).toMatchObject({
      columns: { status: "refund_pending", last_error: ORDER_NOT_MADE },
      refusal: null,
      refund: true,
    })
  })

  it("names an order whose money isn't taken, and converts the attempt only once it is, or at the last look", () => {
    const refused = { ok: false, message: "Razorpay refused the request (capture)" } as const
    const exists = (more = {}): SettlePlan => ({
      outcome: "order_exists",
      attempt_id: "pa_01",
      provider: "razorpay",
      order_id: "order_01",
      payment_id: "pay_01",
      ...more,
    })
    const waiting = {
      columns: {
        id: "pa_01",
        status: "settling",
        order_id: "order_01",
        last_error: "Razorpay refused the request (capture)",
      },
    }
    const made: CompletionResult = { ok: true, order_id: "order_01" }
    expect(settleOutcome(exists(), undefined, undefined, AT, refused)).toMatchObject(waiting)
    expect(settleOutcome(plan("razorpay"), undefined, made, AT, refused)).toMatchObject(waiting)

    const converted = {
      columns: { status: "converted", order_id: "order_01", razorpay_payment_id: "pay_01" },
    }
    expect(settleOutcome(exists(), undefined, undefined, AT, { ok: true })).toMatchObject(converted)
    expect(settleOutcome(exists({ last: true }), undefined, undefined, AT, refused)).toMatchObject(
      converted
    )
    // One that converted before is looked at for its other payments alone.
    for (const taken of [refused, { ok: true } as const]) {
      const looked = settleOutcome(exists({ settled: true }), undefined, undefined, AT, taken)
      expect(looked.columns).toBeNull()
    }
  })

  it("changes nothing while Razorpay can't be asked, and keeps that a payment of another amount was told", () => {
    const left = (outcome: "unread" | "unmatched"): SettlePlan => ({
      ...{ outcome, attempt_id: "pa_01", provider: "razorpay" },
    })
    expect(settleOutcome(left("unread"), undefined, undefined, AT).columns).toBeNull()
    expect(settleOutcome(left("unmatched"), undefined, undefined, AT)).toEqual({
      columns: { id: "pa_01", last_error: "razorpay_unmatched_payment" },
      refusal: null,
      refund: false,
    })
  })
})

// ADR 0195.
describe("whether a hold ran out before its payment came", () => {
  const passed = new Date(AT.getTime() - 60_000)
  const row = { status: "active", late: false, end_reason: null, expires_at: passed } as const

  it("is so once its deadline passed with no payment that the store had taken up", () => {
    expect(ranOutUnpaid(row, AT)).toBe(true)
    expect(ranOutUnpaid({ ...row, status: "expired", end_reason: "lapsed" }, AT)).toBe(true)
    expect(ranOutUnpaid({ ...row, status: "expired", end_reason: "superseded" }, AT)).toBe(true)
    expect(ranOutUnpaid({ ...row, expires_at: new Date(AT.getTime() + 1) }, AT)).toBe(false)
  })

  it("isn't so of a payment that came in time, whose order the store failed to make until then", () => {
    expect(ranOutUnpaid({ ...row, status: "settling" }, AT)).toBe(false)
  })

  it("stays as it was once the pieces were taken again for the payment", () => {
    const retaken = { ...row, status: "settling", late: true } as const
    expect(ranOutUnpaid({ ...retaken, end_reason: "lapsed" }, AT)).toBe(true)
    expect(ranOutUnpaid(retaken, AT)).toBe(false)
  })
})

describe("why a payment goes back", () => {
  it("is the bag's change, a piece that was gone, or an order the store couldn't make", () => {
    expect(refundReasonOf("attempt_superseded")).toBe("bag_changed")
    expect(refundReasonOf(ORDER_NOT_MADE)).toBe("order_not_made")
    for (const reason of ["temporarily_reserved", "insufficient_inventory", null]) {
      expect(refundReasonOf(reason)).toBe("unavailable")
    }
  })

  it("is in the attempt's answer once its payment goes back, and never before", () => {
    const answerOf = (status: PaymentAttemptRow["status"]) =>
      attemptAnswer({
        id: "pa_01",
        cart_id: "cart_01",
        provider: "razorpay",
        status,
        end_reason: null,
        expires_at: AT,
        amount_paise: 159_800,
        late: false,
        order_id: null,
        razorpay_order_id: null,
        last_error: ORDER_NOT_MADE,
      })
    for (const status of ["refund_pending", "refunded", "refund_failed"] as const) {
      expect(answerOf(status).refund_reason).toBe("order_not_made")
    }
    for (const status of ["active", "settling", "converted", "expired"] as const) {
      expect(answerOf(status)).not.toHaveProperty("refund_reason")
    }
  })
})

describe("the end of an attempt's 72 hours", () => {
  const made = new Date("2026-10-05T04:00:00.000Z")
  const deadline = new Date("2026-10-05T04:10:00.000Z")
  const end = new Date("2026-10-08T04:10:00.000Z")

  it("counts from the deadline it was made with, though a late payment's visits move it", () => {
    expect(settleWindowEnd({ expires_at: deadline, created_at: made, late: false })).toEqual(end)
    const moved = new Date("2026-10-07T12:00:00.000Z")
    expect(settleWindowEnd({ expires_at: moved, created_at: made, late: true })).toEqual(end)
  })

  it("counts from it too while an attempt is settling, whose tries move the deadline", () => {
    const moved = new Date("2026-10-05T04:12:00.000Z")
    const settling = {
      expires_at: moved,
      created_at: made,
      late: false,
      status: "settling",
    } as const
    expect(settleWindowEnd(settling)).toEqual(end)
  })

  it("never comes later than 72 hours after the deadline that stands", () => {
    expect(settleWindowEnd({ expires_at: deadline, created_at: AT, late: true })).toEqual(end)
    expect(settleWindowEnd({ expires_at: deadline })).toEqual(end)
  })
})
