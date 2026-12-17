import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { CHECKOUT_MODULE } from "../../../modules/checkout"
import type { AttemptColumns, PaymentAttemptRow } from "../../../modules/checkout/attempt"
import type CheckoutModuleService from "../../../modules/checkout/service"

export type ReadAttemptInput = Readonly<{ attempt_id: string }>

/** The attempt, or the generated service's 404. A read. */
export const readAttemptStep = createStep(
  "read-attempt",
  async ({ attempt_id }: ReadAttemptInput, { container }) => {
    const checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
    return new StepResponse<PaymentAttemptRow>(await checkout.retrievePaymentAttempt(attempt_id))
  }
)

// Settle's one write of what the attempt becomes (ADR 0137), or none when it stays as it stands.
// Never undone: once money has moved, a failure is recorded, never rolled back.
export const writeAttemptStep = createStep(
  "write-attempt",
  async ({ columns }: Readonly<{ columns: AttemptColumns | null }>, { container }) => {
    if (columns) {
      await container.resolve<CheckoutModuleService>(CHECKOUT_MODULE).updatePaymentAttempts(columns)
    }
    return new StepResponse(undefined)
  }
)
