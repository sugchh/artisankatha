import { MedusaError } from "@medusajs/framework/utils"
import * as Sentry from "@sentry/node"

import { overrideClock } from "../clock"
import { reportFailure } from "../report"

// The seam is Sentry's transport (04 F.9): the SDK is started here with a
// DSN that names nowhere and a transport that sends nothing, and every
// event it would send is kept as `beforeSend` sees it. The reporter itself
// starts Sentry only when nothing has, so the test's client is the one it
// reports to.
//
// The old file's cases through the store's one function: the old store had a function for payments,
// one for couriers and one for tax corrections (ADR 0150). Its log line ends with the cause, in the
// words ADR 0144 lets a log carry, where the old line held the label and the ids alone.

function recordingLogger() {
  const errors: string[] = []
  return { logger: { error: (message: string) => void errors.push(message) }, errors }
}

const events: Sentry.ErrorEvent[] = []

beforeAll(() => {
  Sentry.initWithoutDefaultIntegrations({
    dsn: "https://public@sentry.invalid/1",
    transport: (options) => Sentry.createTransport(options, async () => ({})),
    beforeSend(event) {
      events.push(event)
      return null
    },
  })
})

beforeEach(() => {
  events.length = 0
})

afterAll(async () => {
  await Sentry.close()
})

describe("reportFailure", () => {
  it("logs one line of the label, the ids and the cause, and raises a Sentry error with the same label and ids", async () => {
    const { logger, errors } = recordingLogger()
    const cause = new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      "Session: payses_01 was not authorized with the provider."
    )

    reportFailure(logger, "settle_failed", { attempt_id: "pa_01" }, cause)
    await Sentry.flush(2_000)

    expect(errors).toEqual([
      "settle_failed attempt_id=pa_01 cause=Session: payses_01 was not authorized with the provider.",
    ])
    expect(events).toHaveLength(1)
    expect(events[0]!.tags).toEqual({ label: "settle_failed", attempt_id: "pa_01" })
    expect(events[0]!.exception?.values?.[0]?.value).toBe(
      "Session: payses_01 was not authorized with the provider."
    )
  })

  it("keeps the error that was thrown as the event's exception, and its words out of the log", async () => {
    const { logger, errors } = recordingLogger()

    reportFailure(
      logger,
      "reconcile_failed",
      { attempt_id: "pa_02" },
      new Error("Timed-out acquiring lock.")
    )
    await Sentry.flush(2_000)

    expect(errors).toEqual(["reconcile_failed attempt_id=pa_02 cause=Error"])
    expect(events[0]!.tags).toEqual({ label: "reconcile_failed", attempt_id: "pa_02" })
    expect(events[0]!.exception?.values?.[0]).toMatchObject({
      type: "Error",
      value: "Timed-out acquiring lock.",
    })
  })

  // The store's own (ADR 0150): Medusa's refusals quote what they refuse.
  it("takes an email out of the log's cause", () => {
    const { logger, errors } = recordingLogger()
    const refused = new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Customer with email: asha@example.com, already exists."
    )

    reportFailure(logger, "settle_failed", { attempt_id: "pa_07" }, refused)

    expect(errors).toEqual([
      "settle_failed attempt_id=pa_07 cause=Customer with email: [email], already exists.",
    ])
  })

  it("names the event by its label when the cause is the store's own sentence", async () => {
    const { logger, errors } = recordingLogger()

    reportFailure(logger, "refund_failed", { attempt_id: "pa_03" }, "razorpay_failed")
    await Sentry.flush(2_000)

    expect(errors).toEqual(["refund_failed attempt_id=pa_03 cause=razorpay_failed"])
    expect(events[0]!.exception?.values?.[0]).toMatchObject({
      type: "refund_failed",
      value: "razorpay_failed",
    })
  })

  it("gives the log its own words for the cause when the caller has better ones", async () => {
    const { logger, errors } = recordingLogger()
    const refused = new Error("Razorpay refused the request (refund): Insufficient balance")

    reportFailure(logger, "refund_failed", { attempt_id: "pa_04" }, refused, "razorpay_refused")
    await Sentry.flush(2_000)

    expect(errors).toEqual(["refund_failed attempt_id=pa_04 cause=razorpay_refused"])
    expect(events[0]!.exception?.values?.[0]?.value).toBe(
      "Razorpay refused the request (refund): Insufficient balance"
    )
  })

  // The store's own (ADR 0195). A limit is told once a day, so an open issue would keep the next account's
  // from the operator. What fails again and again stays one issue, as Sentry groups it by its stack.
  it("makes an issue of its own of each account at each of its limits, and of no other label's record", async () => {
    const { logger } = recordingLogger()
    const reached = (kind: string, customer_id: string) =>
      reportFailure(logger, "limit_reached", { kind, customer_id }, "An account is at its limit")

    reached("cash_orders", "cus_01")
    reached("unpaid_holds", "cus_01")
    reached("cash_orders", "cus_02")
    reportFailure(logger, "settle_failed", { attempt_id: "pa_08" }, "No order was made")
    await Sentry.flush(2_000)

    expect(events.map(({ fingerprint }) => fingerprint)).toEqual([
      ["limit_reached", "cash_orders", "cus_01"],
      ["limit_reached", "unpaid_holds", "cus_01"],
      ["limit_reached", "cash_orders", "cus_02"],
      undefined,
    ])
  })

  // The store's own (ADR 0206). What is told once a day is to be read each day, and Sentry emails the operator
  // of an issue only as it opens.
  it("makes a new issue each day, by the day in India, of each order whose parcel is back and whose money isn't", async () => {
    const { logger } = recordingLogger()
    let at = "2026-12-25T09:00:00.000Z"
    const restoreClock = overrideClock(() => new Date(at))
    const told = (order_id: string) =>
      reportFailure(logger, "returned_not_refunded", { order_id }, "₹1,598 is still to go back")

    told("order_01")
    told("order_02")
    at = "2026-12-25T18:29:59.000Z"
    told("order_01")
    at = "2026-12-25T18:30:00.000Z"
    told("order_01")
    restoreClock()
    await Sentry.flush(2_000)

    const issues = events.map(({ fingerprint }) => fingerprint?.join(" "))
    expect(issues).toEqual([
      "returned_not_refunded order_01 2026-12-25",
      "returned_not_refunded order_02 2026-12-25",
      "returned_not_refunded order_01 2026-12-25",
      "returned_not_refunded order_01 2026-12-26",
    ])
  })

  // The store's own (ADR 0200).
  it("makes a new issue each day too of each order and each payment attempt whose refund failed", async () => {
    const { logger } = recordingLogger()
    let at = "2026-12-26T09:00:00.000Z"
    const restoreClock = overrideClock(() => new Date(at))
    const failed = (ids: { order_id: string } | { attempt_id: string }) =>
      reportFailure(logger, "refund_failed", ids, "Razorpay refused the refund")

    failed({ order_id: "order_01" })
    failed({ order_id: "order_02" })
    failed({ attempt_id: "pa_01" })
    at = "2026-12-27T09:00:00.000Z"
    failed({ order_id: "order_01" })
    failed({ attempt_id: "pa_01" })
    restoreClock()
    await Sentry.flush(2_000)

    const issues = events.map(({ fingerprint }) => fingerprint?.join(" "))
    expect(issues).toEqual([
      "refund_failed order_01 2026-12-26",
      "refund_failed order_02 2026-12-26",
      "refund_failed pa_01 2026-12-26",
      "refund_failed order_01 2026-12-27",
      "refund_failed pa_01 2026-12-27",
    ])
  })

  // The store's own (ADR 0150): a workflow rejects with a plain copy of its error, and the copy's
  // stack is the one line that says where.
  it("keeps the stack of a workflow's plain copy, and sends one error once however often it is reported", async () => {
    const { logger } = recordingLogger()
    const thrown = (function askRazorpay() {
      return new Error("Razorpay is unavailable (orderPayments)")
    })()
    // As Medusa copies one: every property, the stack and the SDK's own mark among them.
    const copy = () =>
      Object.fromEntries(
        ["name", ...Object.getOwnPropertyNames(thrown)].map((key) => [
          key,
          Reflect.get(thrown, key),
        ])
      )

    reportFailure(logger, "settle_failed", { attempt_id: "pa_05" }, copy())
    await Sentry.flush(2_000)
    const frames = events[0]!.exception?.values?.[0]?.stacktrace?.frames ?? []
    expect(frames.at(-1)?.function).toBe("askRazorpay")

    reportFailure(logger, "reconcile_failed", { attempt_id: "pa_06" }, thrown)
    reportFailure(logger, "reconcile_failed", { attempt_id: "pa_06" }, copy())
    await Sentry.flush(2_000)
    expect(events).toHaveLength(2)
  })

  it("raises a failed courier event tagged with the AWB and the courier's status", async () => {
    const { logger } = recordingLogger()

    reportFailure(
      logger,
      "courier_event_failed",
      { awb: "700000000123", courier_status: "DELIVERED" },
      new Error("Shiprocket's tracking does not confirm DELIVERED: it reads In Transit")
    )
    await Sentry.flush(2_000)

    expect(events).toHaveLength(1)
    expect(events[0]!.tags).toEqual({
      label: "courier_event_failed",
      awb: "700000000123",
      courier_status: "DELIVERED",
    })
    expect(events[0]!.exception?.values?.[0]?.value).toBe(
      "Shiprocket's tracking does not confirm DELIVERED: it reads In Transit"
    )
  })

  it("raises a workflow's plain-object refusal as an error with its words, and names what an unreadable event lacked", async () => {
    const { logger, errors } = recordingLogger()

    reportFailure(
      logger,
      "courier_event_failed",
      { awb: null, courier_status: null },
      { name: "MedusaError", message: "The courier event names no AWB", __isMedusaError: true }
    )
    await Sentry.flush(2_000)

    expect(errors).toEqual([
      "courier_event_failed awb=none courier_status=none cause=The courier event names no AWB",
    ])
    expect(events[0]!.tags).toEqual({
      label: "courier_event_failed",
      awb: "none",
      courier_status: "none",
    })
    expect(events[0]!.exception?.values?.[0]).toMatchObject({
      type: "MedusaError",
      value: "The courier event names no AWB",
    })
    // The object itself, with whatever it held, never goes.
    expect(events[0]!.extra ?? {}).toEqual({})
  })

  it("raises a failed tax correction tagged with the order and the correction", async () => {
    const { logger } = recordingLogger()

    reportFailure(
      logger,
      "tax_correction_failed",
      { order_id: "order_01", correction: "credit_note" },
      {
        name: "MedusaError",
        message: "The credit note would take back ₹2 more than its invoice has left",
      }
    )
    await Sentry.flush(2_000)

    expect(events).toHaveLength(1)
    expect(events[0]!.tags).toEqual({
      label: "tax_correction_failed",
      order_id: "order_01",
      correction: "credit_note",
    })
    expect(events[0]!.exception?.values?.[0]).toMatchObject({
      type: "MedusaError",
      value: "The credit note would take back ₹2 more than its invoice has left",
    })
  })
})
