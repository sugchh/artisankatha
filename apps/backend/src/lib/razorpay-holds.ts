import { RAZORPAY, paise, toPaise, type Paise } from "@artisankatha/shared"
import { MedusaError, RefundStatus } from "@medusajs/framework/utils"

import { razorpayAccount } from "../modules/razorpay/account"
import { RazorpayError, type RazorpayRefund } from "../modules/razorpay/client"
import { sameMoney, type HeldPayment } from "./parcel-money"

// What Razorpay itself says of the money that the store's rows say it holds (ADR 0171). The two part
// where nothing tells the store: a refund made in Razorpay's dashboard, and every refund and
// cancellation of a day that a restored dump lacks. The rows would send such a parcel for nothing.

/** A payment as Razorpay is asked about it. */
export type RazorpayHeldPayment = HeldPayment & Readonly<{ provider_id: string; data?: unknown }>

/**
 * What went back of a payment, by Razorpay's own list of its refunds, that the store's rows don't have.
 * One that Razorpay has failed gave its money back to the store, so it doesn't count there. One that the
 * store has asked for counts here whatever became of it: its money isn't the parcel's either way.
 */
export function unknownRefunds(
  { refunds }: HeldPayment,
  held: readonly Pick<RazorpayRefund, "amount" | "status">[]
): Paise {
  const known = (refunds ?? [])
    .filter((row) => row?.status !== RefundStatus.FAILED)
    .reduce((sum, row) => sum + toPaise(Number(row?.amount ?? 0)), 0)
  const gone = held
    .filter(({ status }) => status !== "failed")
    .reduce((sum, { amount }) => sum + amount, 0)
  return paise(gone > known && !sameMoney(gone, known) ? gone - known : 0)
}

/** The same of every payment online of an order, by one read of Razorpay each. */
export async function goneAtRazorpay(payments: readonly RazorpayHeldPayment[]): Promise<Paise> {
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
