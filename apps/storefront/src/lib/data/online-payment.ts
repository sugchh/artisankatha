import {
  OnlinePaymentResponse,
  type OnlineClosed,
  type OnlinePaymentDTO,
} from "@artisankatha/shared"

import { sessionHeaders, type Bearer } from "@/lib/data/session"
import { isUnauthorized, readStore, storePath } from "@/lib/medusa/request"
import { reportFailure } from "@/lib/report"

/**
 * Whether paying online is closed to the signed-in shopper just now, and from when it opens again, as the
 * checkout says it before a press (ADR 0195). Null while it is open, and when nobody answers for it: the
 * press is refused by the same rule, so a read that fails keeps nobody from the checkout.
 */
export async function readOnlineClosed(as?: Bearer): Promise<OnlineClosed | null> {
  return (await readOnlinePayment(as))?.closed ?? null
}

/**
 * What a press of Pay is refused for just now, and from when one goes through again: a limit of a day, or
 * the pause after three unpaid holds in an hour, which the checkout doesn't say before a press.
 */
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
