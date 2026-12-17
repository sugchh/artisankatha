import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { CHECKOUT_MODULE } from "../../../modules/checkout"
import type CheckoutModuleService from "../../../modules/checkout/service"

export type SupersedeAttemptsInput = Readonly<{
  attempts: readonly { id: string; end_reason: "superseded" | "lapsed" }[]
}>

// A changed bag, address or way to pay always gets a fresh attempt (ADR 0137): the cart's earlier
// active attempts end, so their holds stop counting at once. Undoing it puts them back as they
// were, should the new attempt fail to start.
export const supersedeAttemptsStep = createStep(
  "supersede-attempts",
  async ({ attempts }: SupersedeAttemptsInput, { container }) => {
    const checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
    if (attempts.length > 0) {
      await checkout.updatePaymentAttempts(
        attempts.map(({ id, end_reason }) => ({ id, status: "expired" as const, end_reason }))
      )
    }
    return new StepResponse(
      undefined,
      attempts.map(({ id }) => id)
    )
  },
  async (ids, { container }) => {
    if (!ids?.length) return
    const checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
    await checkout.updatePaymentAttempts(
      ids.map((id) => ({ id, status: "active" as const, end_reason: null }))
    )
  }
)
