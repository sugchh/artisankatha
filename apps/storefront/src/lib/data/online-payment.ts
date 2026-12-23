import { OnlinePaymentResponse, type OnlineClosed } from "@artisankatha/shared"

import { sessionHeaders, type Bearer } from "@/lib/data/session"
import { isUnauthorized, readStore, storePath } from "@/lib/medusa/request"
import { reportFailure } from "@/lib/report"

/**
 * Whether paying online is closed to the signed-in shopper just now, and from when it opens again (ADR
 * 0174). Null while it is open, and when nobody answers for it: the press is refused by the same rule, so
 * a read that fails keeps nobody from the checkout.
 */
export async function readOnlineClosed(as?: Bearer): Promise<OnlineClosed | null> {
  const headers = as ?? (await sessionHeaders())
  if (!headers) return null
  try {
    const path = storePath`/store/customers/me/online-payment`
    return (await readStore(OnlinePaymentResponse, path, undefined, headers)).closed
  } catch (error) {
    if (!isUnauthorized(error)) reportFailure("checkout_online_limit_read_failed", error)
    return null
  }
}
