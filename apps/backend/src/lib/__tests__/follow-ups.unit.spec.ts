import { rateBpFromPercent, type Paise } from "@artisankatha/shared"

import type { OrderTaxes } from "../../modules/invoicing/corrections"
import { cashNotRecorded, onlineNotRecorded } from "../cash-owed"
import {
  followUpsOwed,
  type FollowUpAttempt,
  type FollowUpOrder,
  type FollowUpRows,
} from "../follow-ups"
import type { EmailRow } from "../send-email"

// The store's own cases (ADR 0164, ADR 0168): what the follow-up job owes, from an order's rows and
// the clock alone. The emails themselves, and the rows Medusa keeps of them, are
// integration-tests/http/follow-ups.spec.ts's.

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
/** Two runs an hour apart, when the second starts a moment early, and the run before it. */
const HOUR_ON = HOUR - 5_000
const RUN_BEFORE = 55 * MINUTE + 5_000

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
  taxes: [],
  emails: [],
  reports: [],
  alerts: true,
  ...changes,
})

/** The half-made orders to report now, each with which of the two it is. */
const halfMade = (given: FollowUpRows) =>
  followUpsOwed(given, now).flatMap(({ order_id, half_made }) =>
    half_made ? [[order_id, half_made.kind]] : []
  )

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
    expect(owed(after(5 * HOUR, "failure", RUN_BEFORE))).toEqual([])
    expect(owed(after(5 * HOUR, "failure", HOUR_ON))).toEqual(PLACED)
    // One that fails before it has a row, such as an order that can't be read, leaves none.
    expect(owed({ ...after(30 * MINUTE, "failure", 20 * MINUTE), emails: [] })).toEqual([])
    expect(owed({ ...after(70 * MINUTE, "failure", HOUR_ON), emails: [] })).toEqual(PLACED)
  })

  it("waits for its own time alone, not for an hour after a failure from before it was due", () => {
    // The job sent it 10 minutes on, SES refused it, and it waits for its 3 hours, not for 1 more.
    expect(owed(after(3 * HOUR, "failure", 3 * HOUR - 11 * MINUTE))).toEqual(PLACED)
    expect(owed(after(3 * HOUR + MINUTE, "failure", 2 * MINUTE))).toEqual(PLACED)
    expect(owed(after(3 * HOUR + 5 * MINUTE, "failure", 4 * MINUTE))).toEqual([])
  })

  /** A parcel that a courier's scan moved just long enough ago for its email to be owed. */
  const parcel = (changes: object) => ({
    id: "ful_1",
    shipped_at: ago(10 * MINUTE),
    marked_shipped_by: null,
    labels: [{ tracking_number: "AWB1", tracking_url: "https://shiprocket.co/tracking/AWB1" }],
    ...changes,
  })

  it("is its shipped email for a parcel that a courier's scan moved, from that scan on", () => {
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

  it("is no shipped email for a parcel that has been delivered, and still the one of the order's other parcel on its way", () => {
    const shipped = (first: object, second: object, emails: EmailRow[] = []) => {
      const fulfillments = [parcel(first), parcel({ id: "ful_2", ...second })]
      return owed(rows(placed(9 * DAY, { fulfillments }), { emails }))
    }
    const delivered = { shipped_at: ago(DAY), delivered_at: ago(MINUTE) }
    const onItsWay = { shipped_at: ago(DAY), delivered_at: null }

    expect(shipped(onItsWay, onItsWay)).toEqual(["shipped:ful_1", "shipped:ful_2"])
    expect(shipped(delivered, onItsWay)).toEqual(["shipped:ful_2"])
    expect(shipped(onItsWay, delivered)).toEqual(["shipped:ful_1"])
    expect(shipped(delivered, delivered)).toEqual([])
    // One that failed, or that a backend died in the middle of, goes no more either.
    for (const status of ["failure", "pending"] as const) {
      const both = ["shipped:ful_1", "shipped:ful_2"]
      const emails = both.map((idempotency_key) => ({ idempotency_key, status }))
      expect(shipped(delivered, onItsWay, emails)).toEqual(["shipped:ful_2"])
    }
  })

  // The store's own (ADR 0206).
  it("is no shipped email for a parcel that comes back", () => {
    const fulfillments = [parcel({ comes_back: true }), parcel({ id: "ful_2" })]
    expect(owed(rows(placed(9 * DAY, { fulfillments })))).toEqual(["shipped:ful_2"])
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
    expect(owes!.emails.map(({ key, record_id }) => [key, record_id])).toEqual([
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

  it("is the refund email that the cancelled one promised, from when Razorpay took the refund on", () => {
    const refund = (id: string, went: number) => ({
      ...{ id, status: "succeeded", created_at: ago(DAY + HOUR), updated_at: ago(went) },
    })
    const refunds = [refund("ref_1", DAY + 1), refund("ref_2", 10 * MINUTE)]
    const order = (changes: Partial<FollowUpOrder>) =>
      placed(9 * DAY, {
        ...{ status: "canceled", canceled_at: ago(DAY) },
        payment_collections: [{ payments: [{ id: "pay_1", refunds }] }],
        ...changes,
      })
    expect(owed(rows(order({})))).toEqual(["cancelled:order_1", "refund:ref_2"])
    const early = [{ id: "pay_1", refunds: [refund("ref_2", 10 * MINUTE - 1)] }]
    expect(owed(rows(order({ payment_collections: [{ payments: early }] })))).toEqual([
      "cancelled:order_1",
    ])
  })

  it("is no refund email of a payment refunded before the order was made, and one for each refund since", () => {
    const refund = (id: string, age: number) => ({
      id,
      status: "succeeded",
      created_at: ago(age),
    })
    const emails = (...payments: { id: string; refunds: ReturnType<typeof refund>[] }[]) =>
      owed(rows(placed(DAY, { payment_collections: [{ payments }] }))).slice(PLACED.length)
    const first = { id: "pay_1", refunds: [refund("ref_1", DAY + 1)] }
    expect(emails(first)).toEqual([])
    expect(emails(first, { id: "pay_2", refunds: [refund("ref_2", HOUR)] })).toEqual([
      "refund:ref_2",
    ])
    // Admin's Check status can cancel a payment of an order that stands, whose refund is its own.
    const cancelled = { id: "pay_1", canceled_at: ago(DAY), refunds: [refund("ref_1", DAY)] }
    expect(emails(cancelled)).toEqual(["refund:ref_1"])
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

describe("the order the job takes things up in", () => {
  it("gives each of 20 orders a turn before any has a second, though Amazon hangs and a run gets through one", () => {
    const orders = Array.from({ length: 20 }, (_, n) =>
      placed(5 * HOUR - n * MINUTE, {
        id: `order_${n}`,
        metadata: { v: 1, attempt_id: `pa_${n}`, promise: null },
      })
    )
    const failedAt = new Map<string, Date>()
    /** The order that the run this many five minutes on starts with, and fails at. */
    const takenBy = (runs: number) => {
      const at = new Date(now.getTime() + runs * 5 * MINUTE)
      const attempts = orders.map(({ id }, n) =>
        converted({ id: `pa_${n}`, order_id: id, follow_up_failed_at: failedAt.get(id) ?? null })
      )
      const emails = orders.map(({ id }) => ({
        idempotency_key: `order-confirmed:${id}`,
        status: "failure" as const,
      }))
      const [first] = followUpsOwed(
        { ...rows(orders[0]!), orders, attempts, emails, alerts: false },
        at
      )
      failedAt.set(first!.order_id!, at)
      return first!.order_id
    }
    const oldestFirst = orders.map(({ id }) => id)
    expect(oldestFirst.map((_, run) => takenBy(run))).toEqual(oldestFirst)
    // Then the one that failed the longest ago.
    expect(oldestFirst.map((_, run) => takenBy(20 + run))).toEqual(oldestFirst)
  })

  it("puts a payment that couldn't become an order between the orders, by when its refund was taken", () => {
    const refunded = converted({ id: "pa_2", status: "refunded", order_id: null })
    const holder = { id: "cart_1", customer: { email: "asha@example.com", has_account: true } }
    const taken = (refund_taken_at: Date, follow_up_failed_at: Date | null = null) =>
      followUpsOwed(
        rows(placed(5 * HOUR), {
          attempts: [converted(), { ...refunded, refund_taken_at, follow_up_failed_at }],
          carts: [holder],
        }),
        now
      ).map(({ attempt_id }) => attempt_id)
    expect(taken(ago(HOUR))).toEqual(["pa_1", "pa_2"])
    expect(taken(ago(6 * HOUR))).toEqual(["pa_2", "pa_1"])
    expect(taken(ago(6 * HOUR), ago(2 * HOUR))).toEqual(["pa_1", "pa_2"])
  })
})

describe("the cash of a delivered order", () => {
  type Payment = Readonly<Record<string, unknown>>
  const parcel = (delivered_at: Date | null, id = "ful_1") => ({ id, delivered_at })
  const cash = (changes: Payment = {}) => ({
    id: "pay_1",
    provider_id: "pp_cod_cod",
    captured_at: null,
    canceled_at: null,
    ...changes,
  })
  /** An order placed 9 days ago whose parcel was delivered this long ago: the fulfilment it owes. */
  const owes = (
    age: number,
    {
      payment = cash(),
      order = {},
      given = {},
    }: { payment?: Payment; order?: object; given?: object } = {}
  ) =>
    followUpsOwed(
      rows(
        placed(9 * DAY, {
          fulfillments: [parcel(ago(age))],
          payment_collections: [{ payments: [payment as { id: string }] }],
          transactions: [],
          ...order,
        }),
        given
      ),
      now
    ).map(({ cash }) => cash)

  it("is owed from 3 hours after the delivery, once the event's own tries are over, for 3 days", () => {
    expect(owes(3 * HOUR - 1)).toEqual([])
    expect(owes(3 * HOUR)).toEqual(["ful_1"])
    expect(owes(3 * DAY)).toEqual(["ful_1"])
    expect(owes(3 * DAY + 1)).toEqual([])
    expect(owes(DAY, { order: { fulfillments: [parcel(null)] } })).toEqual([])
    // A second parcel, delivered later, looks 3 days back from its own day.
    const both = [parcel(ago(4 * DAY)), parcel(ago(DAY), "ful_2")]
    expect(owes(DAY, { order: { fulfillments: both } })).toEqual(["ful_2"])
  })

  it("is recorded only once the payment is captured and the order's transaction says so", () => {
    const captured = cash({ captured_at: ago(DAY) })
    const transactions = [{ reference: "capture" }]
    expect(owes(DAY, { payment: captured, order: { transactions } })).toEqual([])
    // The first try stopped between the two.
    expect(owes(DAY, { payment: captured })).toEqual(["ful_1"])
    const refund = [{ reference: "refund" }]
    expect(owes(DAY, { payment: captured, order: { transactions: refund } })).toEqual(["ful_1"])
  })

  it("is still owed once a return cancelled its payment, until the order records that it was paid", () => {
    // Medusa cancels a payment it hasn't captured when a piece comes back, and asks for the rest.
    const payment = cash({ canceled_at: ago(HOUR) })
    expect(owes(DAY, { payment })).toEqual(["ful_1"])
    expect(owes(3 * DAY + 1, { payment })).toEqual([])
    const transactions = [{ reference: "capture" }]
    expect(owes(DAY, { payment, order: { transactions } })).toEqual([])
  })

  it("is never a payment that another attempt took, whose order was never made", () => {
    // Its making failed after the payment was written, and the shopper changed the bag and ordered.
    const first = cash({ data: { attempt_id: "pa_0" } })
    expect(owes(DAY, { payment: first })).toEqual([])
    const own = cash({ id: "pay_2", data: { attempt_id: "pa_1" } })
    const order = placed(2 * DAY, { payment_collections: [{ payments: [first, own] }] })
    expect(cashNotRecorded(order)).toEqual([own])
  })

  it("is none for a payment online, a parcel that went back to the warehouse, or a cancelled order", () => {
    expect(owes(DAY, { payment: cash({ provider_id: "pp_razorpay_razorpay" }) })).toEqual([])
    const payment = cash({ canceled_at: ago(HOUR) })
    const back = { fulfillments: [parcel(null)] }
    expect(owes(DAY, { payment, order: back })).toEqual([])
    const cancelled = { status: "canceled", canceled_at: ago(HOUR), no_notification: true }
    expect(owes(DAY, { payment, order: cancelled })).toEqual([])
  })

  it("is tried once an hour while it keeps failing", () => {
    const failed = (failedAgo: number) => ({
      given: { attempts: [converted({ follow_up_failed_at: ago(failedAgo) })] },
    })
    expect(owes(DAY, failed(RUN_BEFORE))).toEqual([])
    expect(owes(DAY, failed(HOUR_ON))).toEqual(["ful_1"])
  })

  it("is owed whether or not the order's emails are, and never by a half-made order", () => {
    expect(owes(DAY, { order: { no_notification: true, customer: null } })).toEqual(["ful_1"])
    expect(owes(DAY, { given: { attempts: [converted({ order_id: "order_2" })] } })).toEqual([])
    expect(owes(DAY, { order: { metadata: null } })).toEqual([])
  })
})

describe("a payment online that its order doesn't record", () => {
  type Payment = Readonly<Record<string, unknown>>
  const online = (changes: Payment = {}) => ({
    id: "pay_1",
    provider_id: "pp_razorpay_razorpay",
    captured_at: ago(DAY),
    canceled_at: null,
    refunds: [],
    ...changes,
  })
  const captured = (age: number) => online({ captured_at: ago(age) })
  /** Whether an order that was placed 2 days ago, and has these payments, has one to record. */
  const owes = (
    payments: readonly Payment[],
    order: Partial<FollowUpOrder> = {},
    given: Partial<FollowUpRows> = {}
  ) =>
    followUpsOwed(
      rows(
        placed(2 * DAY, {
          payment_collections: [{ payments: payments as { id: string }[] }],
          transactions: [],
          ...order,
        }),
        given
      ),
      now
    ).some(({ payment }) => payment)

  it("is owed from 10 minutes after its capture, whatever the order's age, for 3 days", () => {
    expect(owes([captured(10 * MINUTE - 1)])).toBe(false)
    expect(owes([captured(10 * MINUTE)])).toBe(true)
    expect(owes([captured(3 * DAY)])).toBe(true)
    expect(owes([captured(3 * DAY + 1)])).toBe(false)
    // The order is made, and Razorpay's event has just added the payment.
    expect(owes([captured(MINUTE)], { created_at: ago(HOUR) })).toBe(false)
  })

  it("is recorded once the order's transactions have a capture, and never by a refund's alone", () => {
    expect(owes([online()], { transactions: [{ reference: "capture" }] })).toBe(false)
    expect(owes([online()], { transactions: [{ reference: "refund" }] })).toBe(true)
    expect(owes([online()], { transactions: null })).toBe(true)
    // Medusa adds the transaction for the payment that was refunded too.
    const refunds = [{ id: "ref_1", status: "succeeded", created_at: ago(HOUR) }]
    expect(owes([online({ refunds })], { transactions: [{ reference: "refund" }] })).toBe(true)
  })

  it("is none for a cancelled order, and still owed when Medusa cancelled the payment alone", () => {
    const cancelled = { status: "canceled", canceled_at: ago(HOUR) }
    expect(owes([online()], cancelled)).toBe(false)
    expect(owes([online({ canceled_at: ago(HOUR) })])).toBe(true)
  })

  it("is none for a payment refunded before the order was made, whether the shopper then paid online or in cash", () => {
    const refunded = (age: number) => ({
      canceled_at: ago(2 * DAY),
      refunds: [{ id: "ref_1", status: "succeeded", created_at: ago(age) }],
    })
    const first = online(refunded(2 * DAY + 1))
    expect(owes([first])).toBe(false)
    expect(owes([first, online({ id: "pay_2", provider_id: "pp_cod_cod" })])).toBe(false)
    expect(owes([first, online({ id: "pay_2" })])).toBe(true)
    const order = { created_at: ago(2 * DAY), payment_collections: [{ payments: [first] }] }
    expect(onlineNotRecorded(order)).toEqual([])
    // Refunded since: the order's own, which Admin shows as outstanding all the same.
    expect(owes([online(refunded(2 * DAY))])).toBe(true)
  })

  it("is none for a payment that isn't captured, or in part alone, which Medusa gives no time, nor for cash", () => {
    expect(owes([online({ captured_at: null })])).toBe(false)
    expect(owes([online({ provider_id: "pp_cod_cod" })])).toBe(false)
    expect(owes([online({ provider_id: "pp_system_default" })])).toBe(false)
    expect(owes([])).toBe(false)
  })

  it("is never a payment that isn't captured beside one that is, which recording would capture", () => {
    const authorized = online({ id: "pay_2", captured_at: null })
    const order = { payment_collections: [{ payments: [online(), authorized] }] }
    expect(onlineNotRecorded(order).map(({ id }) => id)).toEqual(["pay_1"])
  })

  it("is none for an order that its payment attempt doesn't name, as while it is being made, or that was made in Admin", () => {
    const attempts = (order_id: string | null) => ({
      attempts: [converted({ status: "settling", order_id })],
    })
    expect(owes([online()], {}, attempts(null))).toBe(false)
    expect(owes([online()], {}, attempts("order_2"))).toBe(false)
    expect(owes([online()], { metadata: null })).toBe(false)
  })

  it("is tried once an hour while it keeps failing", () => {
    const failed = (failedAgo: number) => ({
      attempts: [converted({ follow_up_failed_at: ago(failedAgo) })],
    })
    expect(owes([online()], {}, failed(RUN_BEFORE))).toBe(false)
    expect(owes([online()], {}, failed(HOUR_ON))).toBe(true)
    // An email of the order that failed before this was due holds it back no hour.
    expect(owes([captured(10 * MINUTE)], {}, failed(MINUTE))).toBe(true)
  })

  it("is owed whether or not the order's emails are", () => {
    expect(owes([online()], { no_notification: true, customer: null })).toBe(true)
  })
})

describe("the credit notes and the cancelled invoice of an order", () => {
  const paise = (rupees: number) => (rupees * 100) as Paise
  /** What a line of this much charges at 5% within the state. */
  const line = (rupees: number) => {
    const tax = paise(rupees * 0.025)
    return {
      hsn: "5208",
      quantity: 1,
      rate_bp: rateBpFromPercent(5),
      line_total_paise: paise(rupees * 1.05),
      taxable_paise: paise(rupees),
      cgst_paise: tax,
      sgst_paise: tax,
      igst_paise: paise(0),
    }
  }
  const piece = {
    ...line(1000),
    ...{ item_id: "ordli_1", description: "Kantha Stole", included: [], sku: "KANTHA-STO-001" },
    ...{ generic_name: "Stole", net_quantity: "1 N", mrp_paise: paise(1050) },
  }
  const invoice = { supply_type: "intra_state" as const, lines: [piece], shipping: null }
  const refund = (id: string, age: number, rupees = 105) => ({
    id,
    amount_paise: paise(rupees),
    created_at: ago(age),
  })
  /** A paid order whose invoice went out 9 days ago, as its tax documents read. */
  const taxes = (changes: Partial<OrderTaxes>): OrderTaxes => ({
    order_id: "order_1",
    canceled_at: null,
    shipped: true,
    invoice: { status: "issued", issued_at: ago(9 * DAY) },
    captured: true,
    refunds: [],
    returns: [],
    answered: [],
    credited: { invoice, earlier: [] },
    ...changes,
  })
  /** Whether that order, placed 9 days ago, is owed a correction. */
  const owes = (changes: Partial<OrderTaxes>, given: Partial<FollowUpRows> = {}) =>
    followUpsOwed(rows(placed(9 * DAY), { taxes: [taxes(changes)], ...given }), now).some(
      ({ tax }) => tax
    )

  it("are owed from 3 hours after a refund that has no note, once the event's own tries are over, for 3 days", () => {
    expect(owes({ refunds: [refund("ref_1", 3 * HOUR - 1)] })).toBe(false)
    expect(owes({ refunds: [refund("ref_1", 3 * HOUR)] })).toBe(true)
    expect(owes({ refunds: [refund("ref_1", 3 * DAY)] })).toBe(true)
    expect(owes({ refunds: [refund("ref_1", 3 * DAY + 1)] })).toBe(false)
    expect(owes({ refunds: [refund("ref_1", DAY)], answered: ["ref_1"] })).toBe(false)
    expect(owes({ refunds: [refund("ref_1", DAY)], invoice: null, credited: null })).toBe(false)
  })

  it("are owed for a cancellation, and for a return of a cash order nobody paid for", () => {
    const cancelled = { canceled_at: ago(DAY), shipped: false }
    expect(owes(cancelled)).toBe(true)
    expect(owes({ ...cancelled, canceled_at: ago(3 * HOUR - 1) })).toBe(false)
    expect(owes({ ...cancelled, answered: ["order_1"] })).toBe(false)
    const cancelledInvoice = { status: "cancelled" as const, issued_at: ago(9 * DAY) }
    expect(owes({ ...cancelled, invoice: cancelledInvoice })).toBe(false)

    const back = (age: number) => [
      {
        id: "ret_1",
        received_at: ago(age),
        items: [{ item_id: "ordli_1", quantity: 1, reason: null }],
      },
    ]
    expect(owes({ captured: false, returns: back(DAY) })).toBe(true)
    expect(owes({ captured: false, returns: back(3 * HOUR - 1) })).toBe(false)
    expect(owes({ captured: false, returns: back(DAY), answered: ["ret_1"] })).toBe(false)
    // A paid order's return waits for its refund.
    expect(owes({ returns: back(DAY) })).toBe(false)
  })

  it("wait for the time of what lacks one, not for another refund's", () => {
    const old = refund("ref_1", 5 * HOUR)
    expect(owes({ refunds: [old, refund("ref_2", HOUR)], answered: ["ref_1"] })).toBe(false)
    expect(owes({ refunds: [old, refund("ref_2", 3 * HOUR)], answered: ["ref_1"] })).toBe(true)
  })

  it("are none when the invoice has nothing left to take back, and still owed when a refund is of more than it has left", () => {
    const whole = { invoice, earlier: [{ lines: [piece], shipping: null }] }
    const refunded = { refunds: [refund("ref_1", 2 * DAY, 1050)], answered: ["ref_1"] }
    // Refunded in full, then cancelled.
    const cancelled = { canceled_at: ago(DAY), shipped: false }
    expect(owes({ ...refunded, ...cancelled, credited: whole })).toBe(false)
    expect(owes({ ...refunded, ...cancelled })).toBe(true)
    // The correction refuses it, and its report tells the operator so.
    const more = [...refunded.refunds, refund("ref_2", DAY)]
    expect(owes({ ...refunded, refunds: more, credited: whole })).toBe(true)
    // So does a note that can't be read.
    expect(owes({ ...refunded, ...cancelled, credited: null })).toBe(true)
  })

  it("are tried once an hour while they keep failing, and never for a half-made order", () => {
    const refunds = [refund("ref_1", DAY)]
    const failed = (failedAgo: number) => ({
      attempts: [converted({ follow_up_failed_at: ago(failedAgo) })],
    })
    expect(owes({ refunds }, failed(RUN_BEFORE))).toBe(false)
    expect(owes({ refunds }, failed(HOUR_ON))).toBe(true)
    expect(owes({ refunds }, { attempts: [converted({ order_id: "order_2" })] })).toBe(false)
    const noPayment = placed(9 * DAY, { payment_collections: [] })
    expect(owes({ refunds }, { orders: [noPayment] })).toBe(false)
  })
})

describe("a half-made order", () => {
  const noPayment = (age: number, changes: Partial<FollowUpOrder> = {}) =>
    rows(placed(age, { payment_collections: [{ payments: [] }], ...changes }))
  const copy = (age: number, order_id: string | null = "order_2") =>
    rows(placed(age), { attempts: [converted({ order_id })] })

  it("is one with no payment recorded, from 10 minutes after it was placed, for 3 days", () => {
    expect(halfMade(noPayment(10 * MINUTE - 1))).toEqual([])
    expect(halfMade(noPayment(10 * MINUTE))).toEqual([["order_1", "no_payment"]])
    expect(halfMade(noPayment(HOUR, { payment_collections: [] }))).toEqual([
      ["order_1", "no_payment"],
    ])
    expect(halfMade(noPayment(3 * DAY))).toEqual([["order_1", "no_payment"]])
    expect(halfMade(noPayment(3 * DAY + 1))).toEqual([])
    expect(halfMade(rows(placed(HOUR)))).toEqual([])
  })

  it("is one whose only payment was refunded before it was made", () => {
    const refunded = (age: number) => ({
      payment_collections: [
        {
          payments: [
            { id: "pay_1", refunds: [{ id: "ref_1", status: "succeeded", created_at: ago(age) }] },
          ],
        },
      ],
    })
    expect(halfMade(noPayment(HOUR, refunded(HOUR + 1)))).toEqual([["order_1", "no_payment"]])
    expect(halfMade(noPayment(HOUR, refunded(HOUR)))).toEqual([])
  })

  it("is a leftover copy too, which its payment attempt doesn't name, with a payment or with none", () => {
    expect(halfMade(copy(10 * MINUTE - 1))).toEqual([])
    expect(halfMade(copy(10 * MINUTE))).toEqual([["order_1", "leftover_copy"]])
    // The attempt became no order, or its row has gone.
    expect(halfMade(copy(HOUR, null))).toEqual([["order_1", "leftover_copy"]])
    expect(halfMade(rows(placed(HOUR), { attempts: [] }))).toEqual([["order_1", "leftover_copy"]])
    const attempts = [converted({ order_id: "order_2" })]
    expect(halfMade({ ...noPayment(HOUR), attempts })).toEqual([["order_1", "leftover_copy"]])
  })

  it("names the order its attempt names, when that is another", () => {
    const named = (given: FollowUpRows) =>
      followUpsOwed(given, now).map(({ half_made }) => half_made?.attempt_order)
    expect(named(copy(HOUR))).toEqual(["order_2"])
    expect(named(copy(HOUR, null))).toEqual([null])
    expect(named(noPayment(HOUR))).toEqual(["order_1"])
  })

  it("is never one that the operator made in Admin, or has cancelled", () => {
    expect(halfMade(noPayment(HOUR, { metadata: null }))).toEqual([])
    const cancelled = { status: "canceled", canceled_at: ago(MINUTE) }
    expect(halfMade(noPayment(HOUR, cancelled))).toEqual([])
    const attempts = [converted({ order_id: "order_2" })]
    expect(halfMade(rows(placed(HOUR, cancelled), { attempts }))).toEqual([])
  })

  it("is reported once an hour", () => {
    const reported = (age: number, reportedAgo: number, order_id = "order_1") =>
      halfMade({ ...copy(age), reports: [{ order_id, at: ago(reportedAgo) }] })
    expect(reported(5 * HOUR, RUN_BEFORE)).toEqual([])
    expect(reported(5 * HOUR, HOUR_ON)).toEqual([["order_1", "leftover_copy"]])
    // Another order's report says nothing of this one.
    expect(reported(5 * HOUR, MINUTE, "order_2")).toEqual([["order_1", "leftover_copy"]])
  })

  it("holds back nothing of the order made after it, whose attempt it shares, and is not held back by it", () => {
    const real = placed(HOUR, { id: "order_2" })
    const attempts = [converted({ order_id: "order_2", follow_up_failed_at: ago(5 * MINUTE) })]
    const both = { ...rows(placed(HOUR)), orders: [placed(HOUR), real], attempts }
    // The order's emails failed 5 minutes ago and wait. The copy is reported all the same.
    expect(owed(both)).toEqual([])
    expect(halfMade(both)).toEqual([["order_1", "leftover_copy"]])
    // The copy was reported 5 minutes ago and waits. The order's emails go all the same.
    const later = {
      ...both,
      attempts: [converted({ order_id: "order_2" })],
      reports: [{ order_id: "order_1", at: ago(5 * MINUTE) }],
    }
    expect(owed(later)).toEqual(["order-confirmed:order_2", "owner-order:order_2"])
    expect(halfMade(later)).toEqual([])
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
      taxes: [],
      emails: [],
      reports: [],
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
