import { followUpsOwed, type FollowUpOrder, type FollowUpRows } from "../follow-ups"

// The store's own cases (ADR 0193): what the follow-up job says and does of an order with a piece
// that nothing keeps for it. Which orders those are is unreserved.unit.spec.ts's.

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

const now = new Date("2026-12-22T12:00:00.000Z")
const ago = (ms: number) => new Date(now.getTime() - ms)

/** An order of an account in cash, placed this long ago, a piece of which isn't reserved. */
const unreserved = (age: number, changes: Partial<FollowUpOrder> = {}): FollowUpOrder => ({
  id: "order_1",
  status: "pending",
  created_at: ago(age),
  metadata: { v: 1, attempt_id: "pa_1", promise: null },
  customer: { email: "asha@example.com", has_account: true },
  payment_collections: [{ payments: [{ id: "pay_1", provider_id: "pp_cod_cod", refunds: [] }] }],
  unreserved: true,
  ...changes,
})
const rows = (order: FollowUpOrder, changes: Partial<FollowUpRows> = {}): FollowUpRows => ({
  orders: [order],
  attempts: [
    {
      ...{ id: "pa_1", cart_id: "cart_1", status: "converted", order_id: "order_1" },
      ...{ refund_taken_at: null, follow_up_failed_at: null },
    },
  ],
  ...{ carts: [], taxes: [], emails: [], reports: [], alerts: true },
  ...changes,
})
const reported = (given: FollowUpRows) =>
  followUpsOwed(given, now).flatMap(({ half_made }) => half_made ?? [])
const emails = (given: FollowUpRows) =>
  followUpsOwed(given, now).flatMap((one) => one.emails.map(({ key }) => key))

const NO_RESERVATION = [{ kind: "no_reservation", attempt_order: "order_1" }]
const PLACED = ["order-confirmed:order_1", "owner-order:order_1"]

describe("an order with a piece that isn't reserved", () => {
  it("is reported once an hour, from 10 minutes after it was placed, for 3 days", () => {
    expect(reported(rows(unreserved(10 * MINUTE - 1)))).toEqual([])
    expect(reported(rows(unreserved(10 * MINUTE)))).toEqual(NO_RESERVATION)
    expect(reported(rows(unreserved(3 * DAY)))).toEqual(NO_RESERVATION)
    expect(reported(rows(unreserved(3 * DAY + 1)))).toEqual([])
    const lastTold = (ms: number) => ({ reports: [{ order_id: "order_1", at: ago(ms) }] })
    expect(reported(rows(unreserved(DAY), lastTold(55 * MINUTE)))).toEqual([])
    expect(reported(rows(unreserved(DAY), lastTold(HOUR)))).toEqual(NO_RESERVATION)
  })

  it("sends no confirmation and no alert until its pieces are reserved, and then both", () => {
    expect(emails(rows(unreserved(HOUR)))).toEqual([])
    expect(emails(rows(unreserved(HOUR, { unreserved: false })))).toEqual(PLACED)
    expect(reported(rows(unreserved(HOUR, { unreserved: false })))).toEqual([])
  })

  it("has everything else done that it is owed", () => {
    // A parcel of its other pieces left and arrived, and its cash was never recorded.
    const arrived = {
      transactions: [],
      fulfillments: [{ id: "ful_1", shipped_at: ago(DAY), delivered_at: ago(4 * HOUR) }],
    }
    const [owed] = followUpsOwed(rows(unreserved(DAY, arrived)), now)
    expect(owed).toMatchObject({ cash: "ful_1", half_made: { kind: "no_reservation" } })
    // A payment online that Razorpay's event added, which nothing on the order says.
    const paid = { id: "pay_1", provider_id: "pp_razorpay_razorpay", captured_at: ago(HOUR) }
    const online = { transactions: [], payment_collections: [{ payments: [paid] }] }
    expect(followUpsOwed(rows(unreserved(HOUR, online)), now)).toMatchObject([
      { payment: true, emails: [], half_made: { kind: "no_reservation" } },
    ])
    const refund = { id: "ref_1", status: "succeeded", created_at: ago(20 * MINUTE) }
    const refunded = { payment_collections: [{ payments: [{ ...paid, refunds: [refund] }] }] }
    expect(emails(rows(unreserved(HOUR, refunded)))).toEqual(["refund:ref_1"])
  })

  it("is no longer reported once the operator has cancelled it, and is owed its cancelled email", () => {
    const cancelled = rows(unreserved(HOUR, { status: "canceled", canceled_at: ago(20 * MINUTE) }))
    expect(reported(cancelled)).toEqual([])
    expect(emails(cancelled)).toEqual(["cancelled:order_1"])
  })

  it("is reported for its payment first when it has none either, and as a leftover copy when it is one", () => {
    const unpaid = unreserved(HOUR, { payment_collections: [{ payments: [] }] })
    expect(reported(rows(unpaid))).toEqual([{ kind: "no_payment", attempt_order: "order_1" }])
    const [converted] = rows(unpaid).attempts
    const attempts = [{ ...converted!, order_id: "order_2" }]
    expect(reported(rows(unreserved(HOUR), { attempts }))).toEqual([
      { kind: "leftover_copy", attempt_order: "order_2" },
    ])
  })

  it("is never one that the operator made in Admin", () => {
    expect(followUpsOwed(rows(unreserved(HOUR, { metadata: null })), now)).toEqual([])
  })
})
