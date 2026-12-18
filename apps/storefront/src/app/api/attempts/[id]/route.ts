import { attemptOutcome, confirmingAnswer, type ConfirmingAnswer } from "@/lib/confirming"
import { readAttempt } from "@/lib/data/attempt"
import { readSession } from "@/lib/data/session"
import { clearCartId, readCartId } from "@/lib/medusa/cookies"
import { isRateLimited, isUnauthorized } from "@/lib/medusa/request"
import { reportFailure } from "@/lib/report"

/**
 * GET /api/attempts/[id] (ADR 0138): the payment-confirming page's poll, answered per request and
 * never stored. The browser never asks Medusa: this handler reads the attempt on the server with
 * the shopper's session, which the backend answers 404 to anyone but the attempt's own customer
 * (ADR 0098). Once the attempt is an order, the answer names the order's page, so the island moves
 * there, and the browser forgets the cart when its cookie still names the bag that became the
 * order, as the checkout does when it opens one; a bag filled since stays. Without a session, or
 * with one Medusa no longer takes, the poll stops and the page, drawn again, asks for a sign-in.
 * Every answer about the payment is a 200. Any other status is no answer, so the poll keeps going
 * and the page never says the payment failed: a backend that can't be read is logged under a
 * fixed label, and the backend's own limit on reads, which a shopper's tabs reach, isn't.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
): Promise<Response> {
  const [{ id }, session] = await Promise.all([params, readSession()])
  if (!session) return answer({ state: "ended" })
  let attempt
  try {
    attempt = await readAttempt(id)
  } catch (error) {
    if (isUnauthorized(error)) return answer({ state: "ended" })
    if (!isRateLimited(error)) reportFailure("attempt_poll_failed", error)
    return answer({ state: "confirming" }, 503)
  }
  const outcome = attemptOutcome(attempt)
  if (outcome.kind === "placed" && (await readCartId()) === attempt?.cart_id) await clearCartId()
  return answer(confirmingAnswer(outcome))
}

function answer(body: ConfirmingAnswer, status = 200): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } })
}
