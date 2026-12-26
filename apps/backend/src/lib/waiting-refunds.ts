import { formatINR, paise, type Paise } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { REFUNDS_MODULE } from "../modules/refunds"
import type RefundsModuleService from "../modules/refunds/service"
import type { WaitingRefundRow } from "../modules/refunds/service"
import { now } from "./clock"
import { assertHeld } from "./lease"
import {
  TOLD_EVERY_MS,
  isStillLookedAt,
  isStillUnsent,
  madeByHandSince,
  receiptOf,
  type FailedRefund,
  type RefundOrder,
  type RefundPayment,
  type RefundRow,
} from "./refund-work"
import { reportFailure } from "./report"

// The refunds of orders that wait for the operator (ADR 0200): one pressed in Admin that never reached
// Razorpay, and one that Razorpay took and its bank then failed (ADR 0199). Nothing sends either by itself.
// Each is on a list in the database from the look that finds it until the one that finds it dealt with,
// and the operator is told of it once a day meanwhile, unless they dismissed it. Whoever writes here holds
// the lock of the order's refunds (order-refunds.ts).

const refunds = (container: MedusaContainer) =>
  container.resolve<RefundsModuleService>(REFUNDS_MODULE)

/** The same, for a run that still has its lock: one that was given up writes nothing more. */
function listOf(container: MedusaContainer): RefundsModuleService {
  assertHeld()
  return refunds(container)
}

/** The refunds of an order on the list that haven't ended, those that were dismissed among them. */
export const readWaiting = (
  container: MedusaContainer,
  orderId: string
): Promise<WaitingRefundRow[]> =>
  refunds(container).listWaitingRefunds({ order_id: orderId, ended_at: null })

/** Every refund on the list that the operator is told of, with when they last were. */
export const readTold = (
  container: MedusaContainer
): Promise<Pick<WaitingRefundRow, "order_id" | "told_at">[]> =>
  refunds(container).listWaitingRefunds(
    { ended_at: null, dismissed_at: null },
    { select: ["order_id", "told_at"] }
  )

/** What the list has, or had, of one refund of an order. */
export const readListed = (
  container: MedusaContainer,
  orderId: string,
  refundId: string
): Promise<WaitingRefundRow[]> =>
  refunds(container).listWaitingRefunds({ order_id: orderId, refund_id: refundId })

/** Whether the operator is told of a refund on the list. */
export const isTold = ({ ended_at, dismissed_at }: WaitingRefundRow) => !ended_at && !dismissed_at

/**
 * Whether the job goes on giving back by itself what a cancelled order kept, by the refunds of it on the list.
 * Each of its looks does, also one that is for a refund on the list.
 */
export const isStillTried = (order: RefundOrder, listed: readonly WaitingRefundRow[]): boolean =>
  isStillLookedAt(order, now()) || listed.some(isTold)

/** Has the operator told no more of a refund on the list. */
export async function dismissWaiting(
  container: MedusaContainer,
  { id }: WaitingRefundRow,
  dismissed_by: string
): Promise<void> {
  await listOf(container).updateWaitingRefunds({ id, dismissed_at: now(), dismissed_by })
}

/** What puts a refund on the list. */
type Waiting = Readonly<{
  orderId: string
  paymentId: string
  row: RefundRow
  /** Razorpay's id of the refund that failed, or none for one that never reached Razorpay. */
  failedId: string | null
  left: Paise
}>

/**
 * Puts a refund on the list: told of just now, dismissed, or neither yet. It takes the place of any there
 * under the same receipt: that one was asked for again since.
 */
export async function putOnList(
  container: MedusaContainer,
  { orderId, paymentId, row, failedId, left }: Waiting,
  state: Partial<Pick<WaitingRefundRow, "told_at" | "dismissed_at" | "dismissed_by">> = {}
): Promise<void> {
  const receipt = receiptOf(row)
  const before = (await readWaiting(container, orderId)).filter((one) => one.receipt === receipt)
  await endAll(container, before)
  await listOf(container).createWaitingRefunds({
    ...{ order_id: orderId, payment_id: paymentId, refund_id: row.id, receipt },
    ...{ failed_id: failedId, amount_paise: left, asked_at: new Date(row.created_at) },
    ...state,
  })
}

async function endAll(
  container: MedusaContainer,
  rows: readonly Pick<WaitingRefundRow, "id">[]
): Promise<void> {
  if (rows.length === 0) return
  const ended_at = now()
  await listOf(container).updateWaitingRefunds(rows.map(({ id }) => ({ id, ended_at })))
}

/** A refund that a look found failed, with Razorpay's id of the one that did. */
export type FoundFailed = FailedRefund & Readonly<{ failedId: string }>

/**
 * Brings what the list has of a payment up to what a look at Razorpay found, and tells of each that waits
 * and that the operator wasn't told of in the last day. One that was sent again stays, untold, while Razorpay
 * still works on it: that one can fail as well, long after the job's other looks have ended. Whatever else
 * the list has of it has ended: it went, or its order was cancelled. Answers whether it told of any.
 */
export async function tellOfWaiting(
  container: MedusaContainer,
  order: RefundOrder,
  paymentId: string,
  { failed, pending }: Readonly<{ failed: readonly FoundFailed[]; pending: readonly string[] }>
): Promise<boolean> {
  const listed = (await readWaiting(container, order.id)).filter(
    ({ payment_id }) => payment_id === paymentId
  )
  const payment = listed.some(neverReached) ? await readPayment(container, paymentId) : undefined
  const waiting = payment ? unsentOf(order, payment, listed) : []
  // One that failed again since is another failure, also when the operator had dismissed the first.
  const found = failed.map((refund) => ({
    refund,
    one: listed.find(
      ({ receipt, failed_id }) => receipt === receiptOf(refund.row) && failed_id === refund.failedId
    ),
  }))
  const kept = [...waiting, ...found].map(({ one }) => one)
  const isSentAgain = (one: WaitingRefundRow) => !neverReached(one) && pending.includes(one.receipt)
  await endAll(
    container,
    listed.filter((one) => !kept.includes(one) && !isSentAgain(one))
  )

  let told = false
  for (const { one, byHand } of waiting) {
    if (!isDue(one)) continue
    await listOf(container).updateWaitingRefunds({ id: one.id, told_at: now() })
    tell(container, order.id, neverWent(paise(one.amount_paise), byHand))
    told = true
  }
  for (const { one, refund } of found) {
    if (one && !isDue(one)) continue
    const { row, left, failedId } = refund
    if (one) {
      const told_at = now()
      await listOf(container).updateWaitingRefunds({ id: one.id, told_at, amount_paise: left })
    } else {
      const orderId = order.id
      const waiting = { orderId, paymentId, row, failedId, left }
      await putOnList(container, waiting, { told_at: now() })
    }
    tell(container, order.id, bankFailed(refund))
    told = true
  }
  return told
}

const isDue = (one: WaitingRefundRow) =>
  isTold(one) &&
  (!one.told_at || now().getTime() - new Date(one.told_at).getTime() >= TOLD_EVERY_MS)

export const neverReached = ({ failed_id }: WaitingRefundRow) => failed_id === null

/** A payment as the rule of those reads it. */
type PaymentOfUnsent = Pick<RefundPayment, "id" | "captures" | "refunds">

/**
 * The refunds of a payment that never reached Razorpay and still wait for the operator, of those on its
 * order's list. Each with what went back from Razorpay's dashboard since it was asked for, in paise.
 */
export const unsentOf = (
  order: Pick<RefundOrder, "status">,
  payment: PaymentOfUnsent,
  listed: readonly WaitingRefundRow[]
): Readonly<{ one: WaitingRefundRow; byHand: readonly Paise[] }>[] =>
  listed
    .filter((one) => one.payment_id === payment.id && neverReached(one))
    .filter((one) => isStillUnsent(order, payment, one))
    .map((one) => {
      const rows = (payment.refunds ?? []).flatMap((row) => row ?? [])
      return { one, byHand: madeByHandSince({ created_at: one.asked_at }, rows) }
    })

/** A payment as the rule reads it, as it stands now. */
async function readPayment(
  container: MedusaContainer,
  id: string
): Promise<PaymentOfUnsent | undefined> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "payment",
    fields: [
      ...["id", "captures.amount", "refunds.id", "refunds.amount", "refunds.status"],
      ...["refunds.idempotency_key", "refunds.created_at"],
    ],
    filters: { id },
  })
  // Typed by hand, so the code reads the same with or without Medusa's generated types.
  return data[0] as unknown as PaymentOfUnsent | undefined
}

/** Tells the operator of a refund of an order. */
export function tell(container: MedusaContainer, orderId: string, words: string): void {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  reportFailure(logger, "refund_failed", { order_id: orderId }, words)
}

/** What Sentry says of a refund that never went, beside what went back from Razorpay's dashboard since. */
export function neverWent(amount: Paise, byHand: readonly Paise[]): string {
  const [its, back] = [formatINR(amount), byHand.map(formatINR).join(" and ")]
  if (byHand.length === 0) {
    return `The ${its} refund pressed in Admin never reached Razorpay, so nothing went. Press Refund again if it is still to go, unless you have pressed it since`
  }
  if (byHand.includes(amount)) {
    return `The ${its} refund made in Razorpay's dashboard is taken for the one of ${its} pressed in Admin before it, which never reached Razorpay. Nothing is left to do, unless you meant both: then press Refund for the other ${its}`
  }
  return `The ${its} refund pressed in Admin never reached Razorpay. ${back} went back from its dashboard since then, which may have been for it too. Press Refund for the ${its} only if it is still to go as well`
}

/** What Sentry says of a refund that Razorpay took and then failed. */
function bankFailed({ left, beside }: FailedRefund): string {
  const amount = formatINR(left)
  const said = `Razorpay took a refund and failed it afterwards, so ${amount} is still to go to the shopper. The store doesn't send it by itself`
  const press = "press Send it again under Order operations on the order's page"
  return beside === undefined
    ? `${said}: ${press}`
    : `${said}. ${formatINR(beside)} went back from Razorpay's dashboard as well, which may have been for it too, so ${press} only if the ${amount} is still to go`
}
