import {
  PAYMENT_HOLD_MINUTES,
  attemptMaySettle,
  paise,
  type AttemptEndReason,
  type ErrorCode,
  type FrozenPromise,
  type PaymentAttemptDTO,
  type PaymentAttemptStatus,
  type PaymentProvider,
  type RefundReason,
} from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { razorpayAccount } from "../razorpay/account"
import type { AttemptCart } from "./cart"
import { readCartOrder } from "./cart"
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

/** Whether an attempt's deadline is further behind `now` than the settle window. */
export function pastSettleWindow(expiresAt: Date | string, now: Date): boolean {
  return now.getTime() - new Date(expiresAt).getTime() > SETTLE_WINDOW_HOURS * 3_600_000
}

/**
 * Whether a payment can still turn the attempt into an order now: one that may settle, inside its
 * settle window. Settle and the job that finishes late payments both decide by this (ADR 0138), so
 * neither settles an attempt the other has closed.
 */
export function settleableAt(
  attempt: Readonly<{
    status: PaymentAttemptStatus
    end_reason: AttemptEndReason | null
    expires_at: Date | string
  }>,
  now: Date
): boolean {
  return attemptMaySettle(attempt) && !pastSettleWindow(attempt.expires_at, now)
}

/** The one receipt a refund of the attempt ever carries, which keeps it to one refund at Razorpay. */
export function refundReceiptOf(attemptId: string): string {
  return `late_${attemptId}`
}

/**
 * Why a payment is given back that nothing of the shopper's kept from its order (ADR 0169): the
 * making of the order failed, or nobody came for the payment while it could still make one.
 */
export const ORDER_NOT_MADE = "order_not_made"

/** Why a refunded attempt's money goes back, in the words the shopper's email and pages go by. */
export function refundReasonOf(lastError: string | null): RefundReason {
  if (lastError === "attempt_superseded") return "bag_changed"
  return lastError === ORDER_NOT_MADE ? "order_not_made" : "unavailable"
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
  refund_receipt?: string | null
}>

/** What settle does next, decided once from the attempt, its cart and Razorpay. */
export type SettlePlan =
  | Readonly<{ outcome: "stored" | "unpaid"; attempt_id: string; provider: PaymentProvider }>
  | Readonly<{
      outcome: "order_exists"
      attempt_id: string
      provider: PaymentProvider
      order_id: string
      /** The Razorpay payment that made it, when the order holds one. */
      payment_id?: string
    }>
  | Readonly<{
      outcome: "unhonoured"
      attempt_id: string
      provider: PaymentProvider
      reason: ErrorCode
      /** The Razorpay payment its refund will give back. */
      payment_id: string | null
    }>
  | Readonly<{
      outcome: "complete"
      attempt_id: string
      provider: PaymentProvider
      cart: AttemptCart
      late: boolean
      payment_id: string | null
      /** Whether Razorpay only authorized the payment, so that the store captures it first. */
      authorized?: boolean
    }>

/** A late payment's pieces taken again, with a fresh promise for the cart, or why not. */
export type ReacquireResult =
  Readonly<{ ok: true; promise: FrozenPromise | null }> | Readonly<{ ok: false; reason: ErrorCode }>

/** Medusa's completion of the cart, answered rather than thrown. */
export type CompletionResult =
  | Readonly<{ ok: true; order_id: string }>
  | Readonly<{ ok: false; unhonoured: true; code: ErrorCode }>
  | Readonly<{ ok: false; unhonoured: false; message: string; code: ErrorCode | null }>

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
 * payment and the receipt) before any money moves. A cash attempt moved no money, so any failure
 * before its order exists gives it up. Any other failure of a payment online is recorded and
 * leaves the attempt settling, for the job that finishes late payments to settle again. So does an
 * order whose money couldn't be taken: the attempt names it, and is converted only once it is
 * (`taken`, ADR 0169).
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
  const converted = (order_id: string, payment_id?: string): SettleOutcome => ({
    columns: taken.ok
      ? {
          id,
          status: "converted",
          order_id,
          settled_at: at,
          ...(payment_id && { razorpay_payment_id: payment_id }),
        }
      : { id, status: "settling", order_id, last_error: taken.message },
    refusal: null,
    refund: false,
  })
  const unhonoured = (reason: ErrorCode, payment_id: string | null): SettleOutcome =>
    plan.provider === "cod"
      ? { columns: abandonedColumns(id, reason), refusal: reason, refund: false }
      : {
          columns: {
            id,
            status: "refund_pending",
            last_error: reason,
            razorpay_payment_id: payment_id,
            refund_receipt: refundReceiptOf(id),
          },
          refusal: reason,
          refund: true,
        }

  switch (plan.outcome) {
    case "stored":
    case "unpaid":
      return unchanged
    case "order_exists":
      return converted(plan.order_id, plan.payment_id)
    case "unhonoured":
      return unhonoured(plan.reason, plan.payment_id)
    case "complete":
      if (reacquired && !reacquired.ok) return unhonoured(reacquired.reason, plan.payment_id)
      if (!completion) return unchanged
      if (completion.ok) return converted(completion.order_id)
      if (completion.unhonoured) return unhonoured(completion.code, plan.payment_id)
      if (plan.provider === "cod") {
        return {
          columns: abandonedColumns(id, completion.message),
          refusal: completion.code,
          refund: false,
        }
      }
      return { columns: { id, last_error: completion.message }, refusal: null, refund: false }
  }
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
>

/** The statuses of an attempt whose payment goes back, or went. */
const REFUND_ATTEMPT_STATUSES: readonly PaymentAttemptStatus[] = [
  "refund_pending",
  "refunded",
  "refund_failed",
]

/**
 * The answer of the attempt routes: the attempt, Razorpay's fields while a prepaid attempt is live
 * and has its Razorpay order, the order once the attempt became one (ADR 0137), and why its payment
 * goes back once it does (ADR 0169). An attempt that is settling is becoming an order, and one that
 * ended has nothing to pay, so neither opens Razorpay's window.
 */
export function attemptAnswer(attempt: AttemptSource): PaymentAttemptDTO {
  const amount = paise(attempt.amount_paise)
  const orderId =
    attempt.provider === "razorpay" && attempt.status === "active"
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
    ...(REFUND_ATTEMPT_STATUSES.includes(attempt.status) && {
      refund_reason: refundReasonOf(attempt.last_error),
    }),
  }
}
