import { paise, toPaise, toRupees, type Paise } from "@artisankatha/shared"
import type { BigNumberInput } from "@medusajs/framework/types"
import { RefundStatus } from "@medusajs/framework/utils"

import { paiseOf } from "./money"

/** Razorpay's least refund, ₹1. Less than that is the rounding of a total with fractions of a paisa. */
export const LEAST_REFUND_PAISE = 100

/** What a payment took and gave back, as Query reads them. */
export type PaymentMoney = Readonly<{
  captures?: readonly (Readonly<{ amount: unknown }> | null)[] | null
  refunds?: readonly (Readonly<{ amount: unknown; status?: string | null }> | null)[] | null
}>

/** An amount of a row, in paise. */
export const amountOf = ({ amount }: Readonly<{ amount: unknown }>): Paise =>
  paiseOf(amount as BigNumberInput)

const sum = (rows: PaymentMoney["captures"]) =>
  (rows ?? []).reduce((total, row) => total + (row ? amountOf(row) : 0), 0)

/**
 * What a payment has given back. A refund counts once Razorpay, or the operator's UPI transfer, has it:
 * one that nobody answered for is still owed (ADR 0191).
 */
export const givenOf = ({ refunds }: PaymentMoney): Paise =>
  paise(sum((refunds ?? []).filter((refund) => refund?.status === RefundStatus.SUCCEEDED)))

/**
 * What a payment took and hasn't given back. A parcel is another matter, and counts a refund that nobody
 * answered for as gone (`heldPaise`, lib/parcel-money.ts).
 */
export function leftOf(payment: PaymentMoney): Paise {
  return paise(Math.max(sum(payment.captures) - givenOf(payment), 0))
}

/**
 * What a press of Refund asks for, in rupees and whole paise (ADR 0194). Admin offers what Medusa has
 * worked out, a third of an order as 1465.6666666666667. Razorpay sends whole paise, so the parts,
 * each rounded, can come to a paisa more than was paid, and Razorpay refused the last of them. A cash
 * order's was written down, and its credit note never came. The last part is what is left.
 */
export function refundInPaise(rupees: number, payment: PaymentMoney): number {
  const [asked, left] = [toPaise(rupees), leftOf(payment)]
  // Each refund before it, and this one, is rounded up by half a paisa at most.
  const roundings = 1 + (payment.refunds ?? []).length
  return toRupees(asked > left && left > 0 && asked - left <= roundings ? left : asked)
}

/**
 * What payments took and still have to give back, once all of it goes back: nought when nobody paid, and
 * once less is left than Razorpay refunds.
 */
export function leftToRefund(payments: readonly PaymentMoney[]): Paise {
  const left = payments.reduce((total, payment) => total + leftOf(payment), 0)
  return paise(left < LEAST_REFUND_PAISE ? 0 : left)
}

/**
 * What a cancelled order still has to give back, of the payments that paid for it (payingPayments):
 * nought for one that stands, for one that nobody paid, and once all of it has gone back. Medusa
 * cancels an order whether or not Razorpay takes its refund.
 */
export function refundOwed(status: string, payments: readonly PaymentMoney[]): Paise {
  return status === "canceled" ? leftToRefund(payments) : paise(0)
}

/**
 * Whether a refund went after its order was cancelled, so that the cancelled email couldn't tell of
 * it. The row's last change says when it went: it may have been asked for with the cancellation.
 */
export function wentAfter(
  { updated_at }: Readonly<{ updated_at?: Date | string | null }>,
  cancelledAt: Date | string | null | undefined
): boolean {
  return Boolean(updated_at && cancelledAt && new Date(updated_at) > new Date(cancelledAt))
}
