import {
  PAYMENT_HOLD_MINUTES,
  attemptMaySettle,
  isErrorCode,
  paise,
  type AttemptEndReason,
  type ErrorCode,
  type FrozenPromise,
  type PaymentAttemptDTO,
  type PaymentAttemptStatus,
  type PaymentProvider,
  type RefundReason,
  type RefundStatus,
} from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { razorpayAccount } from "../razorpay/account"
import type { AttemptCart } from "./cart"
import { readCartOrder } from "./cart"
import type { GatewayRefund } from "./gateway"
import { HOLDING_STATUSES } from "./holds"
import { CHECKOUT_MODULE } from "./index"
import type CheckoutModuleService from "./service"

// The attempt as the routes and the workflows read it (ADR 0137): its deadline, its lock, how long
// a payment can still settle it, what settle makes of it, and the one answer of the attempt routes.

/** The row as the generated service answers it. */
export type PaymentAttemptRow = Awaited<
  ReturnType<CheckoutModuleService["listPaymentAttempts"]>
>[number]

/** The deadline of a hold taken now. Nothing moves it: a second press gets the same one. */
export function holdDeadline(now: Date): Date {
  return new Date(now.getTime() + PAYMENT_HOLD_MINUTES * 60_000)
}

/** The lock settle takes on one attempt, so its callers meet one result. */
export function attemptLockKey(attemptId: string): string {
  return `payment-attempt:${attemptId}`
}

/** How long settle, and a cash order giving its attempt up, wait for a lock. */
export const ATTEMPT_LOCK_TIMEOUT_S = 30

/** How long a workflow's lock on an attempt lives, should the process stop without letting it go. */
export const ATTEMPT_LOCK_TTL_S = 120

/**
 * The lock of the making of a bag's order. Nobody renews settle's own two, and this one is renewed until
 * the order is made or undone (ADR 0167).
 */
export function makingLockKey(cartId: string): string {
  return `making-order:${cartId}`
}

/**
 * The attempt's own events. Razorpay took the refund of a payment the store couldn't honour, and
 * Razorpay says that an attempt's Razorpay order was paid (lib/razorpay-webhook.ts).
 */
export const CHECKOUT_EVENTS = {
  refunded_unavailable: "ak.payment_attempt.refunded_unavailable",
  razorpay_paid: "ak.payment_attempt.razorpay_paid",
} as const

// A payment can reach an expired attempt for as long as Razorpay may still take one late, three
// days. After that the attempt is never settled again.
export const SETTLE_WINDOW_HOURS = 72

/** The columns of an attempt its settle window is counted from. */
export type SettleWindowSource = Readonly<{
  expires_at: Date | string
  created_at?: Date | string
  status?: PaymentAttemptStatus
  late?: boolean
}>

/**
 * The deadline an attempt was made with. Settle moves `expires_at` ahead as it makes an order, and
 * again for each late payment, so a try after a crash can't go by that.
 */
export function firstDeadlineOf({ created_at }: Readonly<{ created_at: Date | string }>): Date {
  return holdDeadline(new Date(created_at))
}

/**
 * When the attempt's settle window closes: 72 hours after the deadline it was made with (ADRs 0190 and
 * 0210). A try to settle moves the deadline and leaves the attempt `settling`, or `late` once it took the
 * pieces again, so the first deadline of either is worked out from when it was made. Any other attempt has
 * the deadline that it was made with.
 */
export function settleWindowEnd({
  expires_at,
  created_at,
  status,
  late,
}: SettleWindowSource): Date {
  const deadline = new Date(expires_at).getTime()
  const moved = late || status === "settling"
  const first = moved && created_at ? firstDeadlineOf({ created_at }).getTime() : deadline
  return new Date(Math.min(first, deadline) + SETTLE_WINDOW_HOURS * 3_600_000)
}

/**
 * The deadline of an attempt after a try that made no order of it, from the attempt as the try found it
 * (ADR 0210). A try holds the pieces for as long as it may take. After it they are held until two minutes
 * past the deadline that the attempt was made with at the most, or until where the deadline stood, when a try
 * that broke off had left it further. A visit of the job's is a try like any other.
 */
export function deadlineAfterTry(
  { created_at, expires_at }: Readonly<{ created_at: Date | string; expires_at: Date | string }>,
  at: Date
): Date {
  const within = ATTEMPT_LOCK_TTL_S * 1000
  const furthest = firstDeadlineOf({ created_at }).getTime() + within
  const stood = new Date(expires_at).getTime()
  return new Date(Math.max(stood, Math.min(at.getTime() + within, furthest)))
}

/** Whether the attempt's settle window has closed. */
export function pastSettleWindow(attempt: SettleWindowSource, now: Date): boolean {
  return now.getTime() > settleWindowEnd(attempt).getTime()
}

/**
 * Whether a payment can still turn the attempt into an order now: one that may settle, inside its
 * settle window. Settle and the job that finishes late payments both decide by this (ADR 0138), so
 * neither settles an attempt the other has closed.
 */
export function settleableAt(
  attempt: SettleWindowSource &
    Readonly<{ status: PaymentAttemptStatus; end_reason: AttemptEndReason | null }>,
  now: Date
): boolean {
  return attemptMaySettle(attempt) && !pastSettleWindow(attempt, now)
}

/**
 * Whether an attempt's hold ran out before the store had a payment for it. A payment that comes after
 * that and goes back leaves the hold what it was, one that nobody paid for (ADR 0195). An attempt that is
 * settling was paid while it held. One whose pieces were taken again kept which of the two it is.
 *
 * It goes by what the store saw. Razorpay says when a payment was begun and not when the bank gave the
 * money, so one that was begun in time can still have come late.
 */
export function ranOutUnpaid(
  attempt: Pick<PaymentAttemptRow, "status" | "late" | "end_reason" | "expires_at">,
  now: Date
): boolean {
  if (attempt.late) return attempt.end_reason === "lapsed"
  return attempt.status !== "settling" && new Date(attempt.expires_at).getTime() <= now.getTime()
}

/** The one receipt a refund of the attempt ever carries, which keeps it to one refund at Razorpay. */
export function refundReceiptOf(attemptId: string): string {
  return `late_${attemptId}`
}

/**
 * Why a payment is given back that nothing of the shopper's kept from its order (ADR 0190): the
 * making of the order failed, or nobody came for the payment while it could still make one.
 */
export const ORDER_NOT_MADE = "order_not_made"

/** Why a payment is given back whose bag became a cash order (ADR 0205). */
export const PAID_IN_CASH_INSTEAD = "paid_in_cash_instead"

/** What `last_error` says of an attempt whose Razorpay order holds a payment of another amount. */
export const PAYMENT_UNMATCHED = "razorpay_unmatched_payment"

/** Why a payment can't be honoured, as `last_error` keeps it: a refusal's code, or the store's own. */
export type UnhonouredReason = ErrorCode | typeof ORDER_NOT_MADE | typeof PAID_IN_CASH_INSTEAD

/** Why a refunded attempt's money goes back, in the words the shopper's email and pages go by. */
export function refundReasonOf(lastError: string | null): RefundReason {
  if (lastError === "attempt_superseded") return "bag_changed"
  if (lastError === ORDER_NOT_MADE || lastError === PAID_IN_CASH_INSTEAD) return lastError
  return "unavailable"
}

/** The columns settle writes, all at once. */
export type AttemptColumns = Readonly<{
  id: string
  status?: PaymentAttemptStatus
  end_reason?: AttemptEndReason | null
  order_id?: string | null
  razorpay_payment_id?: string | null
  last_error?: string | null
  settled_at?: Date | null
  expires_at?: Date
  refund_receipt?: string | null
  refund_id?: string
  refund_status?: RefundStatus
  utr_or_arn?: string | null
  refund_taken_at?: Date
}>

/** What settle does next, decided once from the attempt, its cart and Razorpay. */
export type SettlePlan =
  | Readonly<{
      /**
       * `stored` answers it as it stands. Nothing can be decided yet of two: `unread`, whose payments
       * Razorpay couldn't be asked about, and `placing`, whose bag is being ordered in cash (ADR 0205).
       * `unmatched` is one that Razorpay holds a payment of another amount for.
       */
      outcome: "stored" | "unpaid" | "unread" | "placing" | "unmatched"
      attempt_id: string
      provider: PaymentProvider
    }>
  | Readonly<{
      outcome: "order_exists"
      attempt_id: string
      provider: PaymentProvider
      order_id: string
      /** The Razorpay payment that made it, when the order holds one. */
      payment_id?: string
      /** The attempt named it already, so nothing of the attempt is written again. */
      settled?: boolean
      /** The attempt's window has closed, so nobody comes back to it. */
      last?: boolean
    }>
  | Readonly<{
      outcome: "unhonoured"
      attempt_id: string
      provider: PaymentProvider
      reason: UnhonouredReason
      /** The Razorpay payment its refund will give back. */
      payment_id: string | null
      /** Whether the hold ran out before the payment came (`ranOutUnpaid`). */
      lapsed?: boolean
    }>
  | Readonly<{
      /** Somebody gave the payment back before it became an order, such as Medusa after a failed making. */
      outcome: "given_back"
      attempt_id: string
      provider: PaymentProvider
      reason: UnhonouredReason
      payment_id: string
      refund: GatewayRefund
      lapsed?: boolean
    }>
  | Readonly<{
      outcome: "complete"
      attempt_id: string
      provider: PaymentProvider
      cart: AttemptCart
      late: boolean
      lapsed?: boolean
      payment_id: string | null
      /** Whether Razorpay only authorized the payment, so that the store captures it first. */
      authorized?: boolean
      /** The deadline that the attempt gets if it is still open after this try (`deadlineAfterTry`). */
      deadline_after?: Date
    }>

/** A late payment's pieces taken again, with a fresh promise for the cart, or why not. */
export type ReacquireResult =
  Readonly<{ ok: true; promise: FrozenPromise | null }> | Readonly<{ ok: false; reason: ErrorCode }>

/** Medusa's completion of the cart, answered rather than thrown. */
export type CompletionResult =
  | Readonly<{ ok: true; order_id: string }>
  | Readonly<{ ok: false; unhonoured: true; code: UnhonouredReason }>
  | Readonly<{
      ok: false
      unhonoured: false
      message: string
      code: ErrorCode | null
      /** The refund with which the payment went back, when the making failed once it was taken. */
      given_back?: GatewayRefund
    }>

/** Whether Medusa holds the money of an order's payment online, or why it couldn't be taken. */
export type TakenResult = Readonly<{ ok: true }> | Readonly<{ ok: false; message: string }>

/**
 * What settle leaves: the columns it writes, or none when the attempt stays as it stands; the
 * refusal a cash order answers with when it made no order; and whether it then refunds a payment
 * online it can't honour, whose obligation the columns hold.
 */
export type SettleOutcome = Readonly<{
  columns: AttemptColumns | null
  refusal: ErrorCode | null
  refund: boolean
}>

/** A cash attempt that made no order: given up, so its hold stops counting at once. */
export function abandonedColumns(attemptId: string, why: string): AttemptColumns {
  return { id: attemptId, status: "expired", end_reason: "abandoned", last_error: why }
}

/**
 * Settle's outcome table (ADR 0137), from its plan, the late payment's re-take and the completion.
 * A cart whose order is the attempt's converts it. A payment online the store can't honour is
 * refunded at once (ADR 0138): settle writes the refund's obligation (`refund_pending`, why, the
 * payment and the receipt) before any money moves. One that went back already is never refunded
 * again: the attempt takes that refund for its own, and the job follows it to its end (ADR 0190). A
 * cash attempt moved no money, so any failure before its order exists gives it up. Any other failure
 * of a payment online is recorded and leaves the attempt settling, for the job that finishes late
 * payments to settle again. So does an order whose money couldn't be taken: the attempt names it, and
 * is converted only once it is (`taken`), or at the store's last look. An attempt that is left so gets the
 * deadline that its plan names, since the try had moved it for its own time (ADR 0210).
 */
export function settleOutcome(
  plan: SettlePlan,
  reacquired: ReacquireResult | undefined,
  completion: CompletionResult | undefined,
  at: Date,
  taken: TakenResult = { ok: true }
): SettleOutcome {
  const id = plan.attempt_id
  const unchanged: SettleOutcome = { columns: null, refusal: null, refund: false }
  const left_open = plan.outcome === "complete" &&
    plan.deadline_after && { expires_at: new Date(plan.deadline_after) }
  const ran_out = "lapsed" in plan && plan.lapsed && { end_reason: "lapsed" as const }
  const converted = (order_id: string, payment_id?: string, last = false): SettleOutcome => ({
    columns:
      taken.ok || last
        ? {
            id,
            status: "converted",
            order_id,
            settled_at: at,
            ...(payment_id && { razorpay_payment_id: payment_id }),
          }
        : { id, status: "settling", order_id, last_error: taken.message, ...left_open },
    refusal: null,
    refund: false,
  })
  const givenBack = (
    reason: UnhonouredReason,
    payment_id: string | null,
    refund: GatewayRefund
  ): SettleOutcome => ({
    columns: {
      id,
      status: "refund_pending",
      ...ran_out,
      last_error: reason,
      razorpay_payment_id: payment_id,
      refund_receipt: refundReceiptOf(id),
      refund_id: refund.refund_id,
      refund_status: refund.status,
      utr_or_arn: refund.utr_or_arn,
      refund_taken_at: at,
    },
    refusal: null,
    refund: false,
  })
  const unhonoured = (reason: UnhonouredReason, payment_id: string | null): SettleOutcome =>
    plan.provider === "cod"
      ? { columns: abandonedColumns(id, reason), refusal: refusalOf(reason), refund: false }
      : {
          columns: {
            id,
            status: "refund_pending",
            ...ran_out,
            last_error: reason,
            razorpay_payment_id: payment_id,
            refund_receipt: refundReceiptOf(id),
          },
          refusal: refusalOf(reason),
          refund: true,
        }

  switch (plan.outcome) {
    case "stored":
    case "unpaid":
    case "unread":
    case "placing":
      return unchanged
    case "unmatched":
      return { ...unchanged, columns: { id, last_error: PAYMENT_UNMATCHED } }
    case "order_exists":
      return plan.settled ? unchanged : converted(plan.order_id, plan.payment_id, plan.last)
    case "unhonoured":
      return unhonoured(plan.reason, plan.payment_id)
    case "given_back":
      return givenBack(plan.reason, plan.payment_id, plan.refund)
    case "complete":
      if (reacquired && !reacquired.ok) return unhonoured(reacquired.reason, plan.payment_id)
      if (!completion) return unchanged
      if (completion.ok) return converted(completion.order_id)
      if (completion.unhonoured) return unhonoured(completion.code, plan.payment_id)
      if (completion.given_back) {
        return givenBack(ORDER_NOT_MADE, plan.payment_id, completion.given_back)
      }
      if (plan.provider === "cod") {
        return {
          columns: abandonedColumns(id, completion.message),
          refusal: completion.code,
          refund: false,
        }
      }
      return {
        columns: { id, last_error: completion.message, ...left_open },
        refusal: null,
        refund: false,
      }
  }
}

/** The refusal a cash order answers with, which only the shared codes are. */
function refusalOf(reason: UnhonouredReason): ErrorCode | null {
  return isErrorCode(reason) ? reason : null
}

/**
 * Gives up a cash attempt whose placement failed before settle could, under the attempt's lock so
 * it never races a settle of the same attempt: one that holds and whose cart is no order. Any
 * other is left as it stands.
 */
export async function abandonCodAttempt(
  container: MedusaContainer,
  attemptId: string,
  why: string
): Promise<void> {
  const checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  await container.resolve(Modules.LOCKING).execute(
    attemptLockKey(attemptId),
    async () => {
      const [attempt] = await checkout.listPaymentAttempts({ id: attemptId })
      if (!attempt || !HOLDING_STATUSES.includes(attempt.status) || attempt.order_id) return
      if (await readCartOrder(query, attempt.cart_id)) return
      await checkout.updatePaymentAttempts(abandonedColumns(attemptId, attempt.last_error ?? why))
    },
    { timeout: ATTEMPT_LOCK_TIMEOUT_S }
  )
}

/** The columns of an attempt that its answer reads. */
type AttemptSource = Pick<
  PaymentAttemptRow,
  | "id"
  | "cart_id"
  | "provider"
  | "status"
  | "end_reason"
  | "expires_at"
  | "amount_paise"
  | "late"
  | "order_id"
  | "razorpay_order_id"
  | "last_error"
> &
  Partial<Pick<PaymentAttemptRow, "refund_id">>

/** The statuses of an attempt whose payment goes back, or went. */
export const REFUND_ATTEMPT_STATUSES: readonly PaymentAttemptStatus[] = [
  "refund_pending",
  "refunded",
  "refund_failed",
]

/**
 * The answer of the attempt routes: the attempt, Razorpay's fields while a prepaid attempt is live
 * and has its Razorpay order, the order once the attempt became one (ADR 0137), why its payment goes back
 * once it does (ADR 0190), and whether Razorpay has yet to take that refund (ADR 0200). An attempt that is
 * settling is becoming an order, and one that ended has nothing to pay, so neither opens Razorpay's window.
 * Nor does one that whoever asked found `paid` (ADR 0196), whatever its status: the answer says so until
 * there is the order. One that was asked about while Razorpay was `unread` says that too, since it may be
 * paid (ADR 0203).
 */
export function attemptAnswer(
  attempt: AttemptSource,
  { paid = false, unread = false }: Readonly<{ paid?: boolean; unread?: boolean }> = {}
): PaymentAttemptDTO {
  const amount = paise(attempt.amount_paise)
  const orderId =
    attempt.provider === "razorpay" && attempt.status === "active" && !paid
      ? attempt.razorpay_order_id
      : null
  const keyId = orderId ? razorpayAccount()?.keyId : undefined
  return {
    attempt_id: attempt.id,
    cart_id: attempt.cart_id,
    provider: attempt.provider,
    status: attempt.status,
    end_reason: attempt.end_reason,
    expires_at: new Date(attempt.expires_at).toISOString(),
    amount_paise: amount,
    late: attempt.late,
    razorpay:
      orderId && keyId ? { key_id: keyId, order_id: orderId, amount, currency: "INR" } : null,
    order: attempt.order_id ? { id: attempt.order_id } : null,
    ...(paid && !attempt.order_id && { paid }),
    ...(unread && { unread }),
    ...(REFUND_ATTEMPT_STATUSES.includes(attempt.status) && {
      refund_reason: refundReasonOf(attempt.last_error),
    }),
    // One that Razorpay took and failed names its refund, and its shopper has had the email.
    ...(attempt.status === "refund_failed" &&
      attempt.refund_id === null && { refund_delayed: true as const }),
  }
}
