import {
  followUpsOwed,
  type FollowUpAttempt,
  type FollowUpOrder,
  type FollowUpRows,
} from "../follow-ups"
import type { EmailRow } from "../send-email"

// The store's own cases (ADR 0164, ADR 0167): what the follow-up job owes, from an order's rows and
// the clock alone. The emails themselves, and the rows Medusa keeps of them, are
// integration-tests/http/follow-ups.spec.ts's.

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

const now = new Date("2026-12-22T12:00:00.000Z")
const ago = (ms: number) => new Date(now.getTime() - ms)

/** A paid order of an account, placed this long ago, whose payment attempt names it. */
const placed = (age: number, changes: Partial<FollowUpOrder> = {}): FollowUpOrder => ({
  id: "order_1",
  status: "pending",
  created_at: ago(age),
  canceled_at: null,
  metadata: { v: 1, attempt_id: "pa_1", promise: null },
  no_notification: null,
  customer: { email: "asha@example.com", has_account: true },
  payment_collections: [{ payments: [{ id: "pay_1", refunds: [] }] }],
  fulfillments: [],
  ...changes,
})

/** The attempt that became the order. */
const converted = (changes: Partial<FollowUpAttempt> = {}): FollowUpAttempt => ({
  id: "pa_1",
  cart_id: "cart_1",
  status: "converted",
  order_id: "order_1",
  refund_taken_at: null,
  follow_up_failed_at: null,
  ...changes,
})

/** The order's rows, with its attempt, and no email sent yet. */
const rows = (order: FollowUpOrder, changes: Partial<FollowUpRows> = {}): FollowUpRows => ({
  orders: [order],
  attempts: [converted()],
  carts: [],
  emails: [],
  alerts: true,
  ...changes,
})

/** The keys of the emails that are owed now. */
const owed = (given: FollowUpRows) =>
  followUpsOwed(given, now).flatMap(({ emails }) => emails.map(({ key }) => key))

const PLACED = ["order-confirmed:order_1", "owner-order:order_1"]

describe("what an order is still owed", () => {
  it("is its confirmation and its alert once they are 10 minutes late, when nothing says they were sent", () => {
    expect(owed(rows(placed(10 * MINUTE - 1)))).toEqual([])
    expect(owed(rows(placed(10 * MINUTE)))).toEqual(PLACED)
    expect(owed(rows(placed(40 * MINUTE)))).toEqual(PLACED)
    expect(owed(rows(placed(3 * DAY)))).toEqual(PLACED)
    expect(owed(rows(placed(3 * DAY + 1)))).toEqual([])
  })

  /** The order's rows after its two emails left these behind, as Medusa keeps them. */
  const after = (age: number, status: EmailRow["status"], failedAgo: number | null = null) =>
    rows(placed(age), {
      attempts: [converted({ follow_up_failed_at: failedAgo === null ? null : ago(failedAgo) })],
      emails: PLACED.map((idempotency_key) => ({ idempotency_key, status })),
    })

  it("is nothing once Medusa's row says an email went, however long ago", () => {
    for (const age of [10 * MINUTE, 3 * HOUR, 2 * DAY]) {
      expect(owed(after(age, "success"))).toEqual([])
    }
    const [confirmation] = after(HOUR, "success").emails
    expect(owed(rows(placed(HOUR), { emails: [confirmation!] }))).toEqual(["owner-order:order_1"])
  })

  it("is an email left pending, as late as one with no row", () => {
    expect(owed(after(10 * MINUTE - 1, "pending"))).toEqual([])
    expect(owed(after(10 * MINUTE, "pending"))).toEqual(PLACED)
    expect(owed(after(3 * DAY + 1, "pending"))).toEqual([])
  })

  it("is a failed email from 3 hours on, once the event's own tries are over", () => {
    expect(owed(after(3 * HOUR - 1, "failure"))).toEqual([])
    expect(owed(after(3 * HOUR, "failure"))).toEqual(PLACED)
    expect(owed(after(3 * DAY, "failure"))).toEqual(PLACED)
    expect(owed(after(3 * DAY + 1, "failure"))).toEqual([])
  })

  it("is tried once an hour while it keeps failing", () => {
    expect(owed(after(5 * HOUR, "failure", HOUR - 1))).toEqual([])
    expect(owed(after(5 * HOUR, "failure", HOUR))).toEqual(PLACED)
    // One that fails before it has a row, such as an order that can't be read, leaves none.
    expect(owed({ ...after(30 * MINUTE, "failure", 20 * MINUTE), emails: [] })).toEqual([])
    expect(owed({ ...after(70 * MINUTE, "failure", HOUR), emails: [] })).toEqual(PLACED)
  })

  it("waits for its own time alone, not for an hour after a failure from before it was due", () => {
    // The job sent it 10 minutes on, SES refused it, and it waits for its 3 hours, not for 1 more.
    expect(owed(after(3 * HOUR, "failure", 3 * HOUR - 11 * MINUTE))).toEqual(PLACED)
    expect(owed(after(3 * HOUR + MINUTE, "failure", 2 * MINUTE))).toEqual(PLACED)
    expect(owed(after(3 * HOUR + 5 * MINUTE, "failure", 4 * MINUTE))).toEqual([])
  })

  it("is its shipped email for a parcel that a courier's scan moved, from that scan on", () => {
    const parcel = (changes: object) => ({
      id: "ful_1",
      shipped_at: ago(10 * MINUTE),
      marked_shipped_by: null,
      labels: [{ tracking_number: "AWB1", tracking_url: "https://shiprocket.co/tracking/AWB1" }],
      ...changes,
    })
    const shipped = (changes: object = {}) =>
      owed(rows(placed(9 * DAY, { fulfillments: [parcel(changes)] })))

    expect(shipped()).toEqual(["shipped:ful_1"])
    expect(shipped({ shipped_at: null })).toEqual([])
    expect(shipped({ shipped_at: ago(3 * DAY + 1) })).toEqual([])
    // The operator marked it in Admin, and may have chosen not to notify.
    expect(shipped({ marked_shipped_by: "user_1" })).toEqual([])
    // Its email has nothing to say without the courier's number and page.
    expect(shipped({ labels: [] })).toEqual([])
    expect(shipped({ labels: [{ tracking_number: "AWB1", tracking_url: "" }] })).toEqual([])
  })

  it("is one refund email for each refund that was made, by the payment it is of", () => {
    const refunded = (status: string) => ({
      payment_collections: [
        {
          payments: [
            {
              id: "pay_1",
              refunds: [
                { id: "ref_1", status, created_at: ago(DAY) },
                { id: "ref_2", status, created_at: ago(5 * MINUTE) },
                { id: "ref_3", status, created_at: ago(20 * MINUTE) },
                { id: "ref_4", status, created_at: ago(4 * DAY) },
              ],
            },
          ],
        },
      ],
    })
    const [owes] = followUpsOwed(rows(placed(9 * DAY, refunded("succeeded"))), now)
    expect(owes!.emails.map(({ key, of }) => [key, of])).toEqual([
      ["refund:ref_1", "pay_1"],
      ["refund:ref_3", "pay_1"],
    ])
    expect(owed(rows(placed(9 * DAY, refunded("pending"))))).toEqual([])
    // A cancelled order's refunds are the cancelled email's to tell.
    const cancelled = { status: "canceled", canceled_at: ago(DAY) }
    expect(owed(rows(placed(9 * DAY, { ...refunded("succeeded"), ...cancelled })))).toEqual([
      "cancelled:order_1",
    ])
  })

  it("is the cancelled email alone once the order is cancelled: no confirmation, no alert", () => {
    const cancelled = (age: number) =>
      owed(rows(placed(HOUR, { status: "canceled", canceled_at: ago(age) })))
    expect(cancelled(10 * MINUTE - 1)).toEqual([])
    expect(cancelled(10 * MINUTE)).toEqual(["cancelled:order_1"])
  })

  it("is nothing for an order whose notifications are off", () => {
    expect(owed(rows(placed(HOUR, { no_notification: true })))).toEqual([])
  })

  it("is nothing for an order its payment attempt doesn't name", () => {
    const attempts = (order_id: string | null) => ({ attempts: [converted({ order_id })] })
    // A leftover copy names the attempt, which names the order that was made after it.
    expect(owed(rows(placed(HOUR), attempts("order_2")))).toEqual([])
    expect(owed(rows(placed(HOUR), attempts(null)))).toEqual([])
    expect(owed(rows(placed(HOUR), { attempts: [] }))).toEqual([])
    // The operator made it from a draft in Admin.
    expect(owed(rows(placed(HOUR, { metadata: null })))).toEqual([])
  })

  it("is nothing for an order with no payment, whose emails couldn't say how it was paid", () => {
    expect(owed(rows(placed(HOUR, { payment_collections: [] })))).toEqual([])
    expect(owed(rows(placed(HOUR, { payment_collections: [{ payments: [] }] })))).toEqual([])
  })

  it("is the alert alone for an order with no account, and the confirmation alone with no inbox for the alert", () => {
    const guest = { email: "asha@example.com", has_account: false }
    expect(owed(rows(placed(HOUR, { customer: guest })))).toEqual(["owner-order:order_1"])
    expect(owed(rows(placed(HOUR, { customer: null })))).toEqual(["owner-order:order_1"])
    expect(owed(rows(placed(HOUR), { alerts: false }))).toEqual(["order-confirmed:order_1"])
    const cancelled = { status: "canceled", canceled_at: ago(HOUR), customer: guest }
    expect(owed(rows(placed(HOUR, cancelled)))).toEqual([])
  })
})

describe("what a payment that couldn't become an order is still owed", () => {
  const attempt = (changes: Partial<FollowUpAttempt> = {}): FollowUpAttempt => ({
    id: "pa_1",
    cart_id: "cart_1",
    status: "refund_pending",
    order_id: null,
    refund_taken_at: ago(10 * MINUTE),
    follow_up_failed_at: null,
    ...changes,
  })
  const holder = { id: "cart_1", customer: { email: "asha@example.com", has_account: true } }
  const owes = (changes: Partial<FollowUpAttempt> = {}, given: Partial<FollowUpRows> = {}) =>
    owed({
      orders: [],
      attempts: [attempt(changes)],
      carts: [holder],
      emails: [],
      alerts: true,
      ...given,
    })
  const EMAIL = "payment-refunded-unavailable:pa_1"

  it("is its email, 10 minutes after Razorpay took the refund, for 3 days", () => {
    expect(owes()).toEqual([EMAIL])
    expect(owes({ status: "refunded" })).toEqual([EMAIL])
    expect(owes({ refund_taken_at: ago(10 * MINUTE - 1) })).toEqual([])
    expect(owes({ refund_taken_at: ago(3 * DAY) })).toEqual([EMAIL])
    expect(owes({ refund_taken_at: ago(3 * DAY + 1) })).toEqual([])
    expect(owes({}, { emails: [{ idempotency_key: EMAIL, status: "success" }] })).toEqual([])
  })

  it("is nothing for a refund from before the store kept its time, or one Razorpay then failed", () => {
    expect(owes({ refund_taken_at: null })).toEqual([])
    expect(owes({ status: "refund_failed" })).toEqual([])
  })

  it("is nothing for a cart that no account holds", () => {
    const guest = { id: "cart_1", customer: { email: "asha@example.com", has_account: false } }
    expect(owes({}, { carts: [guest] })).toEqual([])
    expect(owes({}, { carts: [] })).toEqual([])
  })
})
