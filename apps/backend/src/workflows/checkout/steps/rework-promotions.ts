import type { PaymentProvider } from "@artisankatha/shared"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { now } from "../../../lib/clock"
import { CHECKOUT_MODULE } from "../../../modules/checkout"
import { readAttemptCart } from "../../../modules/checkout/cart"
import type CheckoutModuleService from "../../../modules/checkout/service"
import { reworkPromotions } from "../rework-promotions"
import { findLiveAttempt } from "./read-start-context"

export type ReworkPromotionsInput = Readonly<{ cart_id: string; provider: PaymentProvider }>

// The start's own look at the bag's promotions (ADR 0173), before the total is held to the one that
// the page showed. The storefront writes the address and the delivery before each press, which has
// Medusa look as well, but a request to the route alone comes without. The shopper who is paying for
// this very bag keeps its price, so a press that their live attempt answers changes nothing. What
// comes off the bag stays off when the press is refused: see there.
export const reworkPromotionsStep = createStep(
  "rework-promotions",
  async ({ cart_id, provider }: ReworkPromotionsInput, { container, ...run }) => {
    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    const checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
    const cart = await readAttemptCart(query, cart_id)
    const active = await checkout.listPaymentAttempts({ cart_id, status: "active" })
    if (!cart.completed && !findLiveAttempt(active, cart, provider, now())) {
      const { idempotencyKey, transactionId } = run
      await reworkPromotions(
        { container, idempotencyKey, transactionId: String(transactionId) },
        cart_id
      )
    }
    return new StepResponse(undefined)
  }
)
