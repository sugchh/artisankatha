import { RAZORPAY, paise, type Paise } from "@artisankatha/shared"
import { MedusaError, RefundStatus } from "@medusajs/framework/utils"

import { razorpayAccount } from "../modules/razorpay/account"
import { RazorpayError, type RazorpayRefund } from "../modules/razorpay/client"
import { recordedRefunds } from "../modules/razorpay/payments"
import { standingOf, type RefundPayment } from "./refund-work"
import { amountOf } from "./refunds-owed"

// What Razorpay itself says of the money that the store's rows say it holds (ADR 0171). The two part
// where nothing tells the store: a refund made in Razorpay's dashboard, and every refund and
// cancellation of a day that a restored dump lacks. The rows would send such a parcel for nothing.

/**
 * What went back of a payment, by Razorpay's own list of its refunds, that the store's rows don't have.
 * Which refund is known is said once, by the rule that writes the others down (`standingOf`, ADR 0170):
 * one that the store asked for is, whatever became of it, since its money isn't the parcel's either way,
 * and so is one that the operator made in the dashboard in place of a failed one. Any other isn't, though
 * a refund that Razorpay failed leaves the store with as much.
 */
export function unknownRefunds(
  { data, captures, refunds }: Pick<RefundPayment, "data" | "captures" | "refunds">,
  held: readonly RazorpayRefund[]
): Paise {
  // The rows that `heldPaise` counts as gone (lib/parcel-money.ts).
  const rows = (refunds ?? []).flatMap((row) =>
    row && row.status !== RefundStatus.FAILED ? row : []
  )
  const captured = (captures ?? []).reduce((sum, one) => sum + (one ? amountOf(one) : 0), 0)
  const { unknown } = standingOf(rows, recordedRefunds(data), held, captured)
  return paise(unknown.reduce((sum, { amount }) => sum + amount, 0))
}

/** The same of every payment online of an order, by one read of Razorpay each. */
export async function goneAtRazorpay(payments: readonly RefundPayment[]): Promise<Paise> {
  let gone = 0
  for (const payment of payments) {
    const { razorpay_payment_id: id } = (payment.data ?? {}) as { razorpay_payment_id?: unknown }
    if (payment.provider_id !== RAZORPAY || typeof id !== "string") continue
    gone += unknownRefunds(payment, await refundsAt(id))
  }
  return paise(gone)
}

async function refundsAt(paymentId: string) {
  const account = razorpayAccount()
  if (account) return account.api.paymentRefunds(paymentId)
  throw new RazorpayError("unavailable", "The store has no Razorpay account to ask")
}

/** The code of the refusal to ship an order whose refunds the store has still to write down. */
export const REFUNDS_TO_WRITE = "refunds_to_write"

/** That refusal. Whoever pressed has the refunds written once its locks are free (create-shipment.ts). */
export const refundsToWrite = (words: string) =>
  new MedusaError(MedusaError.Types.NOT_ALLOWED, words, REFUNDS_TO_WRITE)
