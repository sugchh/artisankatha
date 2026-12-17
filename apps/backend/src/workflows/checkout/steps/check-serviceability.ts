import type { FrozenPromise, PaymentProvider } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { refuseUndeliverablePayment } from "../../../lib/cash"
import type { ServiceabilityAnswer } from "../../../lib/cod-offer"
import { Refusal } from "../../../lib/errors"
import { now } from "../../../modules/checkout/clock"

export type CheckServiceabilityInput = Readonly<{ cart_id: string; provider: PaymentProvider }>

export type ServiceabilityResult = Readonly<{ promise: FrozenPromise | null }>

/** The courier's dates frozen now, as the order keeps them: none when the courier gave no estimate. */
function freezePromise(answer: ServiceabilityAnswer): FrozenPromise | null {
  return answer.promise ? { ...answer.promise, computed_at: now().toISOString() } : null
}

// The courier asked again at every start (ADR 0137), so a changed address gets its own answer: a
// PIN code no courier serves is refused either way, and cash meets the cash rules over the same
// answer (ADR 0100). The answer's dates are the promise the start freezes on the cart, and the
// order keeps. A read and a rule: nothing to undo.
export const checkServiceabilityStep = createStep(
  "check-serviceability",
  async ({ cart_id, provider }: CheckServiceabilityInput, { container }) => {
    const answer = await refuseUndeliverablePayment(container, cart_id, provider)
    return new StepResponse<ServiceabilityResult>({ promise: freezePromise(answer) })
  }
)

/**
 * A late payment's fresh promise, frozen now. The pieces, not the courier, decide whether a late
 * payment becomes an order, so this asks as for paying online, and a PIN code refused now leaves
 * the order without a promise.
 */
export async function freshPromise(
  container: MedusaContainer,
  cartId: string
): Promise<FrozenPromise | null> {
  try {
    return freezePromise(await refuseUndeliverablePayment(container, cartId, "razorpay"))
  } catch (error) {
    if (error instanceof Refusal) return null
    throw error
  }
}
