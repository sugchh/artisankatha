import {
  BagOrderResponse,
  PaymentAttemptResponse,
  SIGNATURE_REFUSED,
  TURNSTILE_TOKEN_HEADER,
  attemptNotFound,
  type BagOrderDTO,
  type PaymentAttemptBody,
  type PaymentAttemptConfirmBody,
  type PaymentAttemptDTO,
} from "@artisankatha/shared"
import { FetchError } from "@medusajs/js-sdk"
import { cache } from "react"

import { isCartId } from "@/lib/bag"
import { sessionHeaders, type Bearer } from "@/lib/data/session"
import {
  clientIpHeaders,
  isMedusaId,
  isNotFound,
  isRateLimited,
  isUnauthorized,
  readStore,
  storePath,
} from "@/lib/medusa/request"
import { medusa } from "@/lib/medusa/sdk"

// The payment attempt's three routes as the storefront server calls them (ADR 0137, ADR 0138): the
// start, which holds the bag's pieces and opens Razorpay's order, or places a cash order in the same
// request (ADR 0100); the confirm, which settles a payment Razorpay's window handed back; and the
// read, which the payment-confirming page and its poll make. A cart with a customer answers that
// customer's token alone (ADR 0098), and so does an attempt, so each call carries the shopper's
// session, as every cart call does, and the shopper's address, which the backend's limits count by
// (ADR 0091). Each answer is read with the shared contract. Neither write takes the reads'
// deadline: the backend would go on holding or settling while the shopper read that it failed. The
// read goes through readStore, so it does. Beside the three stands the read of what a bag became, its
// order or its paid attempt (ADR 0203), which is one of the cart's own reads and which no limit counts.

/**
 * Starts the bag's attempt, or answers the one that stands for the same bag, address and way to pay,
 * with its deadline unmoved. A cash order carries the security check's token (ADR 0135).
 */
export async function startAttempt(
  cartId: string,
  body: PaymentAttemptBody,
  as: Bearer,
  turnstileToken?: string
): Promise<PaymentAttemptDTO> {
  const headers: Record<string, string> = { ...as, ...(await clientIpHeaders()) }
  if (turnstileToken !== undefined) headers[TURNSTILE_TOKEN_HEADER] = turnstileToken
  const answer = await medusa().client.fetch<unknown>(
    storePath`/store/carts/${cartId}/payment-attempts`,
    { method: "POST", body, headers }
  )
  return PaymentAttemptResponse.parse(answer)
}

/**
 * Settles an attempt with the three fields Razorpay's window signed for its payment, or with none,
 * when the backend settles it on Razorpay's own record of the attempt's order. Either can be asked
 * again.
 */
export async function confirmAttempt(
  attemptId: string,
  body: PaymentAttemptConfirmBody,
  as: Bearer
): Promise<PaymentAttemptDTO> {
  const answer = await medusa().client.fetch<unknown>(
    storePath`/store/payment-attempts/${attemptId}/confirm`,
    { method: "POST", body, headers: { ...as, ...(await clientIpHeaders()) } }
  )
  return PaymentAttemptResponse.parse(answer)
}

/**
 * Whether the backend refused a confirm for what the browser sent: a session that ended, one confirm too
 * many, an attempt that isn't the shopper's, or fields that Razorpay didn't sign for it. Any browser can
 * have these at will. Every other failure is the store's own, a refusal among them, and a payment that is
 * real may be waiting behind it.
 */
export function isBrowsersFault(error: unknown, attemptId: string): boolean {
  if (isUnauthorized(error) || isRateLimited(error)) return true
  const refusals = [SIGNATURE_REFUSED, attemptNotFound(attemptId)]
  return error instanceof FetchError && refusals.includes(error.message)
}

/**
 * What became of a bag that a page names (ADR 0203): its order, or the attempt whose payment is there while
 * no order is made of it yet. Neither, for a bag that is still a bag, for one that isn't the shopper's or
 * doesn't exist, which the backend answers alike, and for a text that can't be a bag's id, which asks it
 * nothing.
 */
export async function readBagOrder(cartId: string, as: Bearer): Promise<BagOrderDTO> {
  if (!isCartId(cartId)) return { order: null }
  try {
    return await readStore(BagOrderResponse, storePath`/store/carts/${cartId}/order`, undefined, as)
  } catch (error) {
    if (isNotFound(error)) return { order: null }
    throw error
  }
}

/**
 * The attempt as its own shopper may read it, or null: when it isn't theirs or doesn't exist, when
 * nobody is signed in, or for an id that can't be an attempt's, which asks the backend nothing.
 * React's cache keeps one read for a render, by the id, so the payment-confirming page and its
 * tab's title share it, a failure included; a route handler reads afresh.
 */
export const readAttempt = cache(async (attemptId: string): Promise<PaymentAttemptDTO | null> => {
  if (!isMedusaId(attemptId, "pa")) return null
  const as = await sessionHeaders()
  if (!as) return null
  try {
    const path = storePath`/store/payment-attempts/${attemptId}`
    return await readStore(PaymentAttemptResponse, path, undefined, {
      ...as,
      ...(await clientIpHeaders()),
    })
  } catch (error) {
    if (isNotFound(error)) return null
    throw error
  }
})
