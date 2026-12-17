import {
  PaymentAttemptResponse,
  TURNSTILE_TOKEN_HEADER,
  type PaymentAttemptBody,
  type PaymentAttemptConfirmBody,
  type PaymentAttemptDTO,
} from "@artisankatha/shared"

import type { Bearer } from "@/lib/data/session"
import { clientIpHeaders, storePath } from "@/lib/medusa/request"
import { medusa } from "@/lib/medusa/sdk"

// The payment attempt's two routes as the storefront server calls them (ADR 0137): the start, which
// holds the bag's pieces and opens Razorpay's order, or places a cash order in the same request
// (ADR 0100); and the confirm, which settles a payment Razorpay's window handed back. A cart with a
// customer answers that customer's token alone (ADR 0098), so each call carries the shopper's
// session, as every cart call does, and the shopper's address, which the backend's limits on
// presses count by (ADR 0091). Each answer is read with the shared contract. Neither call takes the
// reads' deadline: the backend would go on holding or settling while the shopper read that it
// failed.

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
