import type { ErrorCode } from "@artisankatha/shared"

import {
  ORDER_NOT_MADE,
  attemptAnswer,
  refundReasonOf,
  settleOutcome,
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

// ADR 0169.
describe("settle's outcome for an order whose money isn't the store's yet", () => {
  it("names an order whose money isn't taken, and converts the attempt only once it is", () => {
    const refused = { ok: false, message: "Razorpay refused the request (capture)" } as const
    const exists = (): SettlePlan => ({
      outcome: "order_exists",
      attempt_id: "pa_01",
      provider: "razorpay",
      order_id: "order_01",
      payment_id: "pay_01",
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
  })
})
