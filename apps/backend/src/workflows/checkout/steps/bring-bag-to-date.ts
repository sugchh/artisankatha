import type { PaymentProvider } from "@artisankatha/shared"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { now } from "../../../lib/clock"
import { Refusal } from "../../../lib/errors"
import { CHECKOUT_MODULE } from "../../../modules/checkout"
import { readAttemptCart } from "../../../modules/checkout/cart"
import type CheckoutModuleService from "../../../modules/checkout/service"
import { bringBagToDate } from "../bring-bag-to-date"
import { findLiveAttempt } from "./read-start-context"

export type BringBagToDateInput = Readonly<{ cart_id: string; provider: PaymentProvider }>

// The start's own look at the bag (ADR 0173), before the total is held to the one that the page showed:
// its promotions, and the price of each of its pieces today. The storefront writes the address and the
// delivery before each press, which has Medusa look as well, but at the prices only when the place
// changed, and a request to the route alone comes without either. The shopper who is paying for this
// very bag keeps its price, so a press that their live attempt answers changes nothing. Only a piece
// that was deleted is refused to them too, since Medusa can make no order of it, and they would pay for
// nothing. What this writes on the bag stays when the press is refused: see there.
export const bringBagToDateStep = createStep(
  "bring-bag-to-date",
  async ({ cart_id, provider }: BringBagToDateInput, { container, ...run }) => {
    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    const checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
    const cart = await readAttemptCart(query, cart_id)
    if (cart.completed) return new StepResponse(undefined)
    if (cart.has_deleted_piece) throw new Refusal("insufficient_inventory")
    const active = await checkout.listPaymentAttempts({ cart_id, status: "active" })
    if (!findLiveAttempt(active, cart, provider, now())) {
      const { idempotencyKey, transactionId } = run
      await bringBagToDate(
        { container, idempotencyKey, transactionId: String(transactionId) },
        cart_id
      )
    }
    return new StepResponse(undefined)
  }
)
