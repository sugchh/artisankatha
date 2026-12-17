import { PAYMENT_PROVIDER_IDS } from "@artisankatha/shared"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import type { PaymentAttemptRow } from "../../../modules/checkout/attempt"

export type PaymentSessionInput = Readonly<{
  payment_collection_id: string
  provider_id: string
  data: Readonly<{ attempt_id: string; amount_paise: number; cart_id: string }>
}>

// The new attempt's payment session (ADR 0137), on the cart's payment collection, which the start
// made just before when the cart had none. Its data is what the Razorpay provider makes its order
// from: the attempt, its amount and its cart; Medusa adds the session's own id. A read: nothing to
// undo.
export const paymentSessionInputStep = createStep(
  "payment-session-input",
  async ({ attempt }: Readonly<{ attempt: PaymentAttemptRow }>, { container }) => {
    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({
      entity: "cart",
      fields: ["payment_collection.id"],
      filters: { id: attempt.cart_id },
    })
    const collectionId = data[0]?.payment_collection?.id
    if (!collectionId) {
      throw new MedusaError(
        MedusaError.Types.UNEXPECTED_STATE,
        `Cart ${attempt.cart_id} has no payment collection to pay its attempt with`
      )
    }
    return new StepResponse<PaymentSessionInput>({
      payment_collection_id: collectionId,
      provider_id: PAYMENT_PROVIDER_IDS[attempt.provider],
      data: {
        attempt_id: attempt.id,
        amount_paise: attempt.amount_paise,
        cart_id: attempt.cart_id,
      },
    })
  }
)
