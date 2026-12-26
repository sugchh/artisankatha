import {
  OnlinePaymentResponse,
  type OnlineClosed,
  type OnlinePaymentDTO,
} from "@artisankatha/shared"

import { sessionHeaders, type Bearer } from "@/lib/data/session"
import { isUnauthorized, readStore, storePath } from "@/lib/medusa/request"
import type { PaymentOpen } from "@/lib/pay-limits"
import { reportFailure } from "@/lib/report"

/**
 * What stands in the way of paying online for the signed-in shopper just now, as the checkout says it before
 * a press (ADRs 0195 and 0204): a limit of a day, or the pause after three unpaid holds in an hour, with from
 * when it opens again; or a payment of theirs that is open, maybe for another bag. Null while nothing does,
 * and when nobody answers for it: the press is refused by the same rule, so a read that fails keeps nobody
 * from the checkout.
 */
export async function readOnlineClosed(as?: Bearer): Promise<OnlineClosed | PaymentOpen | null> {
  const answer = await readOnlinePayment(as)
  if (!answer) return null
  if (answer.open_payment) return PAYMENT_OPEN
  if (answer.closed) return answer.closed
  // A backend from before `open_payment` leaves it out, and the pause then may stand beside an open payment.
  return answer.open_payment === null ? (answer.press ?? null) : null
}

/** What a press of Pay is refused for just now, whether or not a payment is open. */
export async function readPressClosed(as: Bearer): Promise<OnlineClosed | null> {
  const answer = await readOnlinePayment(as)
  return answer?.press ?? answer?.closed ?? null
}

/**
 * Until when a payment of the shopper's own is open, an ISO time, for the words of a press for another bag
 * (ADR 0204). Null when none is, and when nobody answers for it.
 */
export async function readPaymentOpenUntil(as: Bearer): Promise<string | null> {
  return (await readOnlinePayment(as))?.open_payment?.ends_at ?? null
}

const PAYMENT_OPEN = { reason: "payment_open" } as const satisfies PaymentOpen

async function readOnlinePayment(as?: Bearer): Promise<OnlinePaymentDTO | null> {
  const headers = as ?? (await sessionHeaders())
  if (!headers) return null
  try {
    const path = storePath`/store/customers/me/online-payment`
    return await readStore(OnlinePaymentResponse, path, undefined, headers)
  } catch (error) {
    if (!isUnauthorized(error)) reportFailure("checkout_online_limit_read_failed", error)
    return null
  }
}
