import { readOrderMeta } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { config } from "../config/env"
import { CHECKOUT_MODULE } from "../modules/checkout"
import type CheckoutModuleService from "../modules/checkout/service"
import { shipmentOf } from "../modules/logistics/shipping"
import { wayBackOf } from "../modules/logistics/tracking"
import { markFollowUpFailedWorkflow } from "../workflows/checkout/mark-follow-up-failed"
import { readCancelling } from "./cancelling-orders"
import { now } from "./clock"
import { withClosedAccounts } from "./closed-accounts"
import { captureDeliveredCash } from "./cod-capture"
import { takeWaitingScans } from "./courier-scans"
import { recordOnlinePayment } from "./finish-capture"
import {
  LOOK_BACK_MS,
  emailKeysOf,
  followUpsOwed,
  halfMadeIn,
  type FollowUpOrder,
  type FollowUpParcel,
  type FollowUpRows,
  type Owed,
  type OwedEmail,
} from "./follow-ups"
import { forgetMailboxes } from "./forget-mailboxes"
import { readHalfMadeReports, reportHalfMade } from "./half-made-reports"
import { runJob } from "./jobs"
import { isUnderWay } from "./locks"
import {
  notifyOrderCancelled,
  notifyOrderPlaced,
  notifyOrderShipped,
  notifyRefunds,
} from "./order-notifications"
import { PAID_FOR_ORDER_FIELDS, readOrderShipments } from "./order-view"
import { notifyLateRefund } from "./payment-notifications"
import { finishEveryRefund } from "./refund-job"
import { reportFailure } from "./report"
import { tellOfReturned } from "./returned-not-refunded"
import { readEmailRows } from "./send-email"
import { correctEveryTaxDocument, readOrderTaxes } from "./tax-corrections"
import { readUnreserved } from "./unreserved"

// The follow-up job (ADR 0164, ADR 0168): every five minutes it does what the orders of the last 3
// days are still owed, whether their event was lost or its tries ran out: an email, a credit note or
// a cancelled invoice, a delivered order's cash recorded as paid, and a payment online that a crash
// left off its order. It reads what happened in those days, asks the rule what is owed
// (follow-ups.ts), and calls the function that the subscriber calls, for that email or that order
// alone. The payment has no subscriber, and is recorded as the script finish-capture records one. One
// that fails is reported by its function at once, since no event tries this one again, and never stops
// the run: the attempt's `follow_up_failed_at` keeps the time, and the job leaves the order for an
// hour. What another run has in hand is no failure, and the next run looks again. A half-made order is
// reported once an hour, and nothing is done to it. The courier's scans that the store couldn't take
// go beside them (lib/courier-scans.ts, ADR 0192), and so does the operator's word of a parcel that is
// back while its shopper waits for the money (lib/returned-not-refunded.ts, ADR 0206), and the end of what
// a closed account keeps for the payment limits (lib/forget-mailboxes.ts, ADR 0217). One run at a
// time, under a lock that a second run, finding it held, leaves rather than waits for.

/** The lock one run of the job holds. */
export const FOLLOW_UP_LOCK_KEY = "finish-follow-ups"

/** How long the run waits for an order's payment or tax documents that another run has in hand. */
const LOCK_WAIT_S = 1

/**
 * How long a run goes on to one more order. A release waits a minute for a run to end. An order's
 * emails take 40 seconds at most: 5 for a lock, and 35 for an Amazon that doesn't answer. Its cash,
 * or its payment online, and its tax documents go beside them, and wait 32 at most: a second for each
 * one's lock, and 30 for the credit notes' numbers. The refunds go by the same rule in their own half,
 * and stop at a Razorpay that is away: after 20 seconds, or after 42 on a cancellation that died, which
 * is always the first thing they take up. The next run goes on with the rest.
 */
const NEXT_ORDER_WITHIN_MS = 15_000

/**
 * One thing the run took up, by its key: an order's refunds or its cancellation, an email, an order's
 * cash, its payment online or its tax documents, which was done, failed, or is left to the run that has
 * it in hand, or what the operator alone can do, which was reported: a half-made order, one whose parcel
 * is back and whose money isn't, or a refund that waits for them.
 */
export type FollowUpTry = Readonly<{
  key: string
  outcome: "done" | "failed" | "under_way" | "reported"
}>

/** One run over everything owed; what it took up. */
export async function finishFollowUps(container: MedusaContainer): Promise<FollowUpTry[]> {
  const at = now()
  // Side by side: a Razorpay that doesn't answer holds back no email, nor an Amazon a refund.
  const [refunds, scans, others, returned] = await Promise.all([
    finishEveryRefund(container, at, NEXT_ORDER_WITHIN_MS).catch((cause: unknown) => {
      const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
      reportFailure(logger, "follow_ups_failed", { part: "refunds" }, cause)
      return []
    }),
    takeWaitingScans(container, at, NEXT_ORDER_WITHIN_MS).catch((cause: unknown) => {
      const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
      reportFailure(logger, "follow_ups_failed", { part: "scans" }, cause)
      return []
    }),
    finishTheRest(container, at),
    tellOfReturned(container, at).catch((cause: unknown) => {
      const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
      reportFailure(logger, "follow_ups_failed", { part: "returned" }, cause)
      return []
    }),
    forgetMailboxes(container, at).catch((cause: unknown) => {
      const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
      reportFailure(logger, "follow_ups_failed", { part: "closed_accounts" }, cause)
    }),
  ])
  return [...refunds, ...scans, ...others, ...returned]
}

/** Everything but the refunds: the emails, the cash, a payment online, the tax documents, the reports. */
async function finishTheRest(container: MedusaContainer, at: Date): Promise<FollowUpTry[]> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const tries: FollowUpTry[] = []
  const owed = await readOwed(container, at)
  // The reports first: they take no time, and an Amazon that doesn't answer never holds one up.
  for (const { attempt_id, order_id, half_made } of owed) {
    if (!order_id || !half_made) continue
    await reportHalfMade(logger, { order_id, attempt_id, ...half_made }, at).catch(
      (cause: unknown) => reportFailure(logger, "follow_ups_failed", { attempt_id }, cause)
    )
    tries.push({ key: `half-made:${order_id}`, outcome: "reported" })
  }
  for (const one of owed) {
    const { attempt_id, order_id, emails } = one
    if (emails.length === 0 && !one.cash && !one.payment && !one.tax) continue
    if (now().getTime() - at.getTime() > NEXT_ORDER_WITHIN_MS) {
      logger.info("finish-follow-ups stopped at its time: the next run goes on")
      break
    }
    const [sent, corrected] = await Promise.all([
      Promise.all(emails.map((email) => send(container, email, order_id))),
      recordAndCorrect(container, one),
    ])
    const outcomes = [...sent, ...corrected]
    tries.push(...outcomes)
    if (outcomes.some(({ outcome }) => outcome === "failed")) {
      await markFollowUpFailedWorkflow(container)
        .run({ input: { attempt_id, at } })
        .catch((cause: unknown) => {
          reportFailure(logger, "follow_ups_failed", { attempt_id }, cause)
        })
    }
  }
  return tries
}

/** Sends one email through its subscriber's function, which reports a failure. */
function send(
  container: MedusaContainer,
  { email, key, record_id }: OwedEmail,
  orderId: string | null
): Promise<FollowUpTry> {
  const run = { only: key, ...(orderId && { orderId }) }
  const sent = () => {
    switch (email) {
      case "order-confirmed":
      case "owner-new-order":
        return notifyOrderPlaced(container, record_id, run)
      case "order-shipped":
        return notifyOrderShipped(container, record_id, run)
      case "order-cancelled":
        return notifyOrderCancelled(container, record_id)
      case "refund-initiated":
        // The payment's, of whose refunds the key names one.
        return notifyRefunds(container, record_id, run)
      case "payment-refunded-unavailable":
        return notifyLateRefund(container, record_id)
    }
  }
  return tried(key, sent())
}

/**
 * Records an order's cash, or its payment online, then issues what its tax documents lack. The cash is
 * first, since what a return asks of the documents depends on whether the order was paid.
 */
async function recordAndCorrect(
  container: MedusaContainer,
  { order_id, cash, payment, tax }: Owed
): Promise<FollowUpTry[]> {
  if (!order_id) return []
  const tries: FollowUpTry[] = []
  const run = { wait: LOCK_WAIT_S }
  if (cash) {
    tries.push(await tried(`cash:${order_id}`, captureDeliveredCash(container, cash, run)))
  }
  if (payment) {
    tries.push(await tried(`payment:${order_id}`, recordOnlinePayment(container, order_id, run)))
  }
  if (tax) {
    tries.push(await tried(`tax:${order_id}`, correctEveryTaxDocument(container, order_id, run)))
  }
  return tries
}

/** How one thing went. Its function has reported a failure. */
function tried(key: string, job: Promise<unknown>): Promise<FollowUpTry> {
  return job.then(
    () => ({ key, outcome: "done" }),
    (error: unknown) => ({ key, outcome: isUnderWay(error) ? "under_way" : "failed" })
  )
}

/**
 * Reads what happened in the last 3 days and asks the rule what of it is owed. The reads are the
 * same few however many orders there are, and none of them answers an order that nothing happened
 * to since: the days' refunds, returns, and parcels that left or arrived; the orders of all three
 * with those placed or cancelled; which of the days' orders have a piece that isn't reserved; the
 * shipments of those whose parcel left, which say whether it comes back; their attempts with those
 * whose refund Razorpay took; the tax documents of the ones refunded, returned or cancelled; and the
 * emails' rows.
 */
async function readOwed(container: MedusaContainer, at: Date) {
  if (config.phase !== "run") throw new Error("no follow-ups in the build phase")
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const recent = { $gte: new Date(at.getTime() - LOOK_BACK_MS) }
  // Before the orders: one that ends meanwhile then reads as cancelled below.
  const cancelling = new Set((await readCancelling()).map(({ order_id }) => order_id))

  const [{ data: refunds }, { data: parcels }, { data: returns }] = await Promise.all([
    query.graph({
      entity: "refund",
      fields: ["payment.payment_collection.order.id"],
      filters: { created_at: recent },
    }),
    query.graph({
      entity: "fulfillment",
      fields: ["order.id"],
      filters: { $or: [{ shipped_at: recent }, { delivered_at: recent }] },
    }),
    // One received in part has no `received_at`: its last change stands in, as lib/tax-corrections.ts
    // reads it.
    query.graph({
      entity: "return",
      fields: ["order_id"],
      filters: {
        $or: [{ received_at: recent }, { status: "partially_received", updated_at: recent }],
      },
    }),
  ])
  const known = (ids: readonly (string | null | undefined)[]) => ids.flatMap((id) => id ?? [])
  const refundedOrReturned = known([
    ...refunds.map((refund) => refund.payment?.payment_collection?.order?.id),
    ...returns.map((received) => received.order_id),
  ])
  const touched = [...refundedOrReturned, ...known(parcels.map((parcel) => parcel.order?.id))]
  const { data } = await query.graph({
    entity: "order",
    fields: [
      "id",
      "status",
      "canceled_at",
      "no_notification",
      "email",
      "customer_id",
      "customer.email",
      "customer.has_account",
      "transactions.reference",
      ...PAID_FOR_ORDER_FIELDS,
      "payment_collections.payments.id",
      "payment_collections.payments.provider_id",
      "payment_collections.payments.captured_at",
      "payment_collections.payments.canceled_at",
      "payment_collections.payments.refunds.id",
      "payment_collections.payments.refunds.updated_at",
      "fulfillments.id",
      "fulfillments.shipped_at",
      "fulfillments.delivered_at",
      "fulfillments.data",
      "fulfillments.marked_shipped_by",
      "fulfillments.labels.tracking_number",
      "fulfillments.labels.tracking_url",
    ],
    filters: {
      is_draft_order: false,
      $or: [{ created_at: recent }, { canceled_at: recent }, { id: [...new Set(touched)] }],
    },
  })
  // Typed by hand, so the code reads the same with or without Medusa's generated types. An order that
  // is being cancelled is left to that: its pieces may be free by now and its money gone, and the next
  // run finds what its end owes.
  const standing = (data as unknown as FollowUpOrder[]).filter(({ id }) => !cancelling.has(id))
  const found = await withClosedAccounts(container, standing)
  // An older order's reports and confirmation are over, so nothing asks what of it is reserved.
  const placed = found.filter(({ created_at }) => new Date(created_at) >= recent.$gte)
  const sent = found.filter(({ fulfillments }) => fulfillments?.some((one) => one?.shipped_at))
  const [unreserved, shipments] = await Promise.all([
    readUnreserved(
      container,
      placed.map(({ id }) => id)
    ),
    readOrderShipments(
      container,
      sent.map(({ id }) => id)
    ),
  ])
  const comesBack = (parcel: FollowUpParcel) => {
    const shipment = shipmentOf(shipments, parcel)
    return shipment !== null && wayBackOf(shipment, parcel) !== null
  }
  const orders = found.map((order) => ({
    ...order,
    unreserved: unreserved.has(order.id),
    fulfillments: order.fulfillments?.map(
      (parcel) => parcel && { ...parcel, comes_back: comesBack(parcel) }
    ),
  }))

  const cancelled = orders.filter(
    ({ canceled_at }) => canceled_at && new Date(canceled_at) >= recent.$gte
  )
  const [attempts, taxes] = await Promise.all([
    container.resolve<CheckoutModuleService>(CHECKOUT_MODULE).listPaymentAttempts(
      {
        $or: [
          { id: orders.flatMap(({ metadata }) => readOrderMeta(metadata)?.attempt_id ?? []) },
          { refund_taken_at: recent },
        ],
      },
      {
        select: ["id", "cart_id", "status", "order_id", "refund_taken_at", "follow_up_failed_at"],
      }
    ),
    readOrderTaxes(container, [
      ...new Set([...refundedOrReturned, ...cancelled.map(({ id }) => id)]),
    ]),
  ])
  const refundedCarts = attempts.flatMap((one) => (one.refund_taken_at ? [one.cart_id] : []))
  const { data: carts } =
    refundedCarts.length === 0
      ? { data: [] }
      : await query.graph({
          entity: "cart",
          fields: ["id", "customer.email", "customer.has_account"],
          filters: { id: refundedCarts },
        })

  const rows: Omit<FollowUpRows, "emails" | "reports"> = {
    orders,
    attempts,
    carts,
    taxes,
    alerts: config.orderAlertEmail !== undefined,
  }
  const keys = emailKeysOf(rows, at)
  const [emails, reports] = await Promise.all([
    keys.length === 0 ? [] : readEmailRows(container, keys),
    readHalfMadeReports(halfMadeIn(rows, at)),
  ])
  return followUpsOwed({ ...rows, emails, reports }, at)
}

/**
 * The scheduled run: the lock, then the run, or nothing while another run holds the lock. Answers
 * what it took up, or null when it left the run to the one holding the lock.
 */
export function runFollowUpJob(container: MedusaContainer): Promise<FollowUpTry[] | null> {
  return runJob(container, FOLLOW_UP_LOCK_KEY, () => finishFollowUps(container))
}
